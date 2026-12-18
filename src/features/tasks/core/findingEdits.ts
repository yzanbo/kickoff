// レビュー指摘の登録・状態変更（未対応・修正済み・見送り・再指摘）の操作。
// 完了した回の件数は変えず、レビュー中に登録・再指摘した分だけ進行中の回に紐づける
import type { Project } from "@shared/projects/types";
import type { FindingPatch, NewFindingBody, TaskReviewFinding } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";

const trimmed = (value: string | null | undefined): string | null => value?.trim() || null;

/** 指定した ID 群がそのタスクの未対応の指摘であることを確かめ、重複を除いた ID を返す */
export function validateFixFindingIds(s: TaskService, t: TaskRow, rawIds: readonly number[] | undefined): number[] {
  const ids = [...new Set(rawIds ?? [])];
  if (ids.length === 0) throw new Invalid("修正する未対応のレビュー指摘を 1 件以上選んでください");
  for (const id of ids) {
    const f = s.reviews.getFinding(t.id, id);
    if (!f) throw new Invalid(`レビュー指摘 ID ${id} がこのタスクに見つかりません`);
    if (f.status !== "open") throw new Conflict(`レビュー指摘 ID ${id}「${f.title}」は未対応ではないため修正対象にできません`);
  }
  return ids;
}

export function createFindingEdits(s: TaskService) {
  return {
    /** レビュー指摘を新しく登録する（実装後レビュー中なら進行中の回に紐づけ、ほかは手動登録として回なし） */
    async add(project: Project, number: number, body: NewFindingBody, actor: Actor): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const title = trimmed(body.title);
      if (!title) throw new Invalid("レビュー指摘のタイトルを書いてください");
      const active = t.state === "impl_reviewing" ? s.reviews.startOrResumeReview(t.id, t.round) : undefined;
      const finding = s.reviews.addFinding(t.id, {
        reviewId: active?.id ?? null,
        title,
        body: body.body?.trim() ?? "",
        evidence: trimmed(body.evidence),
        actor,
      });
      s.records.events.add(t.id, actor, { kind: "finding_added", title: finding.title, review_number: finding.first_review_number });
      await s.afterTaskChange(project, t);
      return finding;
    },

    /** レビュー指摘の状態を変える（見送りは利用者のみかつ理由必須。再レビュー中の未対応戻しは進行中の回に再指摘として記録する） */
    async update(project: Project, number: number, findingId: number, patch: FindingPatch, actor: Actor): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const current = s.reviews.getFinding(t.id, findingId);
      if (!current) throw new NotFound("レビュー指摘が見つかりません");
      if (patch.status === "wont_fix" && actor !== "user") {
        throw new Invalid("レビュー指摘を「見送り」にできるのは利用者だけです");
      }
      const note = trimmed(patch.note);
      if (patch.status === "wont_fix" && !note) throw new Invalid("見送りの理由を書いてください");
      if (patch.status === "fixed" && actor === "ai" && !note) throw new Invalid("修正内容を note に書いてください");
      const active = patch.status === "open" && t.state === "impl_reviewing" ? s.reviews.startOrResumeReview(t.id, t.round) : undefined;
      // 既に同じ状態で、再レビュー中の再指摘でもない場合は何もしない
      if (current.status === patch.status && !(patch.status === "open" && active)) return current;
      const updated = s.reviews.updateFindingStatus(t.id, findingId, {
        status: patch.status,
        note,
        reviewId: active?.id ?? null,
        actor,
        // 修正中の訂正（fixed -> open）では今回の修正対象フラグを保持し、再レビュー中の再指摘だけ外す
        clearFixTarget: patch.status === "open" && t.state === "impl_reviewing",
      });
      s.records.events.add(t.id, actor, { kind: "finding_status", title: updated.title, from: current.status, to: updated.status, note });
      await s.afterTaskChange(project, t);
      return updated;
    },
  };
}
