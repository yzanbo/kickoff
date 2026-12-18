// レビュー指摘の登録・状態変更（未対応・修正済み・見送り・再指摘）の操作。
// 完了した回の件数は変えず、レビュー中に登録・再指摘した分だけ、その側の進行中の回に紐づける。AI の登録・再指摘はレビューの作業なので、
// 回が始まる前なら回を始めてから書く。人の操作は、回が始まる前ならレビューの外の操作として回に付けず、回も始めない
import type { Project } from "@shared/projects/types";
import { reviewingSideOf, type FindingPatch, type NewFindingBody, type ReviewWorkplace, type TaskReview, type TaskReviewFinding } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { ReviewEdits } from "./reviewEdits";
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

export function createFindingEdits(s: TaskService, reviews: Pick<ReviewEdits, "ensure">) {
  /** 紐づけるレビューの回（レビュー中だけ。AI は回が始まる前なら始め、人は始まっている回だけ。workplace は AI を呼んだチャットの作業場所） */
  const roundFor = async (project: Project, t: TaskRow, actor: Actor, workplace: ReviewWorkplace | null): Promise<TaskReview | undefined> => {
    const side = reviewingSideOf(t.state);
    if (side === null) return undefined;
    return actor === "ai" ? reviews.ensure(project, t.number, workplace, "レビュー指摘を書け") : s.reviews.startedReview(t.id, side);
  };

  return {
    /** レビュー指摘を新しく登録する（レビュー中なら、その側の回に紐づけ、ほかは回なし） */
    async add(project: Project, number: number, body: NewFindingBody, actor: Actor, workplace: ReviewWorkplace | null = null): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const title = trimmed(body.title);
      if (!title) throw new Invalid("レビュー指摘のタイトルを書いてください");
      const active = await roundFor(project, t, actor, workplace);
      const finding = s.reviews.addFinding(t.id, {
        reviewId: active?.id ?? null,
        title,
        body: body.body?.trim() ?? "",
        evidence: trimmed(body.evidence),
        actor,
      });
      s.records.events.add(t.id, actor, { kind: "finding_added", title: finding.title, review_side: finding.first_review_side, review_number: finding.first_review_number });
      await s.afterTaskChange(project, t);
      return finding;
    },

    /** レビュー指摘の状態を変える（見送りは利用者のみかつ理由必須。レビュー中の未対応戻しは、その側の回に再指摘として記録する） */
    async update(project: Project, number: number, findingId: number, patch: FindingPatch, actor: Actor, workplace: ReviewWorkplace | null = null): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const current = s.reviews.getFinding(t.id, findingId);
      if (!current) throw new NotFound("レビュー指摘が見つかりません");
      if (patch.status === "wont_fix" && actor !== "user") {
        throw new Invalid("レビュー指摘を「見送り」にできるのは利用者だけです");
      }
      const note = trimmed(patch.note);
      if (patch.status === "wont_fix" && !note) throw new Invalid("見送りの理由を書いてください");
      if (patch.status === "fixed" && actor === "ai" && !note) throw new Invalid("修正内容を note に書いてください");
      const active = patch.status === "open" ? await roundFor(project, t, actor, workplace) : undefined;
      // 既に同じ状態で、再レビュー中の再指摘でもない場合は何もしない
      if (current.status === patch.status && !(patch.status === "open" && active)) return current;
      const updated = s.reviews.updateFindingStatus(t.id, findingId, {
        status: patch.status,
        note,
        reviewId: active?.id ?? null,
        actor,
        // 修正中の訂正（fixed -> open）では今回の修正対象フラグを保持し、再レビューの回の再指摘だけ外す
        clearFixTarget: patch.status === "open" && active !== undefined,
      });
      s.records.events.add(t.id, actor, { kind: "finding_status", title: updated.title, from: current.status, to: updated.status, note });
      await s.afterTaskChange(project, t);
      return updated;
    },
  };
}
