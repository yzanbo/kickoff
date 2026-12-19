// レビューの店（記録 reviewRounds.ts・観点 viewpoints.ts・指摘と経緯 findings.ts・修正の記録 fixRecords.ts）をまとめ、控えから戻す
import type { DatabaseSync } from "node:sqlite";
import type { TaskState } from "@shared/chat/chatTask";
import { fixingSideOf, scopeOfSide } from "@shared/tasks/findings";
import { isOpenReview, type ReviewSide } from "@shared/tasks/reviews";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewFindingEntriesTable, taskReviewFindingsTable, taskReviewsTable } from "@/features/tasks/core/tables";
import { answerColumns } from "./findingRows";
import { createFindingStore } from "./findings";
import { createFixRecordStore } from "./fixRecords";
import { createReviewRoundStore } from "./reviewRounds";
import type { RestoredFinding, RestoredReview } from "./reviewLegacy";
import { createViewpointStore } from "./viewpoints";

/** 控えの記録の、まだ終えていない記録を側ごとに 1 つにする（最後のものを残し、ほかは閉じる。索引 idx_task_reviews_open に合わせるため） */
export function oneOpenPerSide<R extends Pick<RestoredReview, "side" | "status">>(list: readonly R[]): R[] {
  const kept = new Set<ReviewSide>();
  return [...list]
    .reverse()
    .map((r) => {
      if (!isOpenReview(r.status)) return r;
      if (kept.has(r.side)) return { ...r, status: "closed" as const };
      kept.add(r.side);
      return r;
    })
    .reverse();
}

export function createReviewStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const reviews = taskReviewsTable.on(db);
  const findings = taskReviewFindingsTable.on(db);
  const entries = taskReviewFindingEntriesTable.on(db);
  const rounds = createReviewRoundStore(db);
  const viewpoints = createViewpointStore(db, clock);
  const findingStore = createFindingStore(db, clock);
  const fixRecords = createFixRecordStore(db);
  const deleteFixRecords = db.prepare("DELETE FROM task_fix_records WHERE task_id = ?");
  const deleteEntries = db.prepare("DELETE FROM task_review_finding_entries WHERE task_id = ?");
  const deleteFindings = db.prepare("DELETE FROM task_review_findings WHERE task_id = ?");
  const deleteReviews = db.prepare("DELETE FROM task_reviews WHERE task_id = ?");

  return {
    ...rounds,
    viewpoints,
    ...findingStore,
    fixRecords,
    /**
     * 控えから記録・観点・指摘・経緯を戻す（記録の ID は側と番号で引き直す。観点は記録と一緒に消える）。修正の記録は控えに書かないので、
     * 修正の状態（state）なら移行と同じく、いま ☑ の付いた直す範囲の指摘で作る（進みの分母が 0 のままにならないように）
     */
    restore(taskId: number, state: TaskState, list: readonly RestoredReview[], findingList: readonly RestoredFinding[]): void {
      tx(db, () => {
        deleteFixRecords.run(taskId);
        deleteEntries.run(taskId);
        deleteFindings.run(taskId);
        deleteReviews.run(taskId);
        const idOf = new Map<string, number>();
        const key = (side: ReviewSide | null, n: number | null) => (side === null || n === null ? null : `${side}:${n}`);
        for (const r of oneOpenPerSide(list)) {
          const inserted = reviews.insert({
            task_id: taskId,
            side: r.side,
            review_number: r.review_number,
            status: r.status,
            workplace_kind: r.workplace_kind,
            worktree_path: r.workplace_kind === "worktree" ? r.worktree_path : null,
            snapshot: null,
            finding_count: r.finding_count,
            started_at: r.started_at,
            completed_at: r.completed_at,
          });
          idOf.set(`${r.side}:${r.review_number}`, inserted.id);
          viewpoints.restore(taskId, inserted.id, r.viewpoints, r.started_at);
        }
        const reviewId = (side: ReviewSide | null, n: number | null) => {
          const k = key(side, n);
          return k === null ? null : (idOf.get(k) ?? null);
        };
        for (const f of findingList) {
          const inserted = findings.insert({
            task_id: taskId,
            first_review_id: reviewId(f.first_review_side, f.first_review_number),
            title: f.title,
            body: f.body,
            evidence: f.evidence,
            side: f.side,
            part: f.side === "impl" ? f.part : null,
            status: f.status,
            resolution: f.resolution,
            selected_for_fix: f.selected_for_fix && f.status === "open",
            needs_human: f.needs_human,
            question: f.question,
            options: f.options,
            skip_reason: f.skip_reason,
            ...answerColumns(f.answer),
            created_by: f.created_by,
            updated_by: f.updated_by,
            created_at: f.created_at,
            updated_at: f.updated_at,
          });
          for (const e of f.entries) {
            entries.insert({
              task_id: taskId,
              finding_id: inserted.id,
              review_id: reviewId(e.review_side, e.review_number),
              kind: e.kind,
              note: e.note,
              actor: e.actor,
              created_at: e.created_at,
            });
          }
        }
        const side = fixingSideOf(state);
        if (side !== null) fixRecords.sync(fixRecords.create(taskId, side, clock.iso()).id, taskId, scopeOfSide(side));
      });
    },
  };
}
