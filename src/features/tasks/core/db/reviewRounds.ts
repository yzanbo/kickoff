// レビューの記録（task_reviews）の店。番号は側ごとに 1 から、進行中と中断中は側ごとに 1 つまで（索引 idx_task_reviews_open）。
// 始める・続ける・閉じるのどれにするかは reviewRoundModel.ts が決め、ここは決めたことを書くだけ
import type { DatabaseSync } from "node:sqlite";
import type { ReviewSide, ReviewWorkplace, TaskReview } from "@shared/tasks/reviews";
import { taskReviewsTable } from "@/features/tasks/core/tables";

type ReviewRow = ReturnType<ReturnType<typeof taskReviewsTable.on>["list"]>[number];

/** 店の中の記録（見ていたものの記録 snapshot も持つ。画面と API には出さない。null = 比べられない） */
export type StoredReview = TaskReview & { snapshot: string | null };

const toStored = ({ id, side, review_number, status, workplace_kind, worktree_path, snapshot, finding_count, started_at, completed_at }: ReviewRow): StoredReview => ({
  id,
  side,
  review_number,
  status,
  workplace_kind,
  worktree_path,
  snapshot,
  finding_count,
  started_at,
  completed_at,
});
const toReview = (row: ReviewRow): TaskReview => {
  const { snapshot: _snapshot, ...review } = toStored(row);
  return review;
};
const workplaceColumns = (wp: ReviewWorkplace) => ({ workplace_kind: wp.kind, worktree_path: wp.kind === "worktree" ? wp.worktree_path : null });

export function createReviewRoundStore(db: DatabaseSync) {
  const reviews = taskReviewsTable.on(db);
  const selectNextNumber = db.prepare("SELECT COALESCE(MAX(review_number), 0) + 1 AS next FROM task_reviews WHERE task_id = ? AND side = ?");
  const selectCompletedOf = db.prepare("SELECT COUNT(*) AS n FROM task_reviews WHERE task_id = ? AND status = 'completed'");
  const selectCompletedIn = db.prepare("SELECT r.task_id, COUNT(*) AS n FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.status = 'completed' GROUP BY r.task_id");
  const selectStartedIn = db.prepare("SELECT r.task_id, r.side FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.status = 'in_progress'");
  const selectReportedCount = db.prepare("SELECT COUNT(DISTINCT finding_id) AS n FROM task_review_finding_entries WHERE review_id = ? AND kind IN ('reported', 'reopened')");

  const openRow = (taskId: number, side: ReviewSide): ReviewRow | undefined => reviews.one("task_id = ? AND side = ? AND status IN ('in_progress', 'interrupted')", [taskId, side]);

  return {
    /** タスクの記録（両側。始めた順） */
    listReviews: (taskId: number): TaskReview[] => reviews.list("task_id = ?", [taskId]).map(toReview),
    /** そのタスクの記録か（ほかのタスクのものは undefined） */
    getReview(taskId: number, id: number): TaskReview | undefined {
      const row = reviews.get(id);
      return row && row.task_id === taskId ? toReview(row) : undefined;
    },
    /** その側の、まだ終えていない記録（進行中か中断中。見ていたものの記録も返す） */
    openReview(taskId: number, side: ReviewSide): StoredReview | undefined {
      const row = openRow(taskId, side);
      return row && toStored(row);
    },
    /** その側の進行中の記録（回が始まる前と中断中は undefined） */
    startedReview(taskId: number, side: ReviewSide): TaskReview | undefined {
      const row = openRow(taskId, side);
      return row?.status === "in_progress" ? toReview(row) : undefined;
    },
    /** その側のいちばん新しい完了した記録（なければ undefined） */
    latestCompletedReview(taskId: number, side: ReviewSide): TaskReview | undefined {
      const last = reviews.list("task_id = ? AND side = ? AND status = 'completed'", [taskId, side]).at(-1);
      return last && toReview(last);
    },
    /** 完了した記録の数（両側） */
    completedCountOf: (taskId: number): number => (selectCompletedOf.get(taskId) as { n: number }).n,
    completedCounts(projectId: number): Map<number, number> {
      return new Map((selectCompletedIn.all(projectId) as { task_id: number; n: number }[]).map((r) => [r.task_id, r.n]));
    },
    /** タスクごとの、進行中の記録がある側（ないタスクは入らない） */
    startedSides(projectId: number): Map<number, ReviewSide[]> {
      const out = new Map<number, ReviewSide[]>();
      for (const r of selectStartedIn.all(projectId) as { task_id: number; side: ReviewSide }[]) out.set(r.task_id, [...(out.get(r.task_id) ?? []), r.side]);
      return out;
    },
    /** 新しい回を進行中で始める（番号はその側の最大の続き。閉じた回も番号を使ったまま） */
    createReview(taskId: number, side: ReviewSide, input: { workplace: ReviewWorkplace | null; snapshot: string | null; at: string }): StoredReview {
      const { next } = selectNextNumber.get(taskId, side) as { next: number };
      const wp = input.workplace ? workplaceColumns(input.workplace) : { workplace_kind: null, worktree_path: null };
      return toStored(reviews.insert({ task_id: taskId, side, review_number: next, status: "in_progress", ...wp, snapshot: input.snapshot, finding_count: null, started_at: input.at, completed_at: null }));
    },
    /** 進行中にして、見ていたものの記録を新しくする（中断中の続き・進行中の続き。作業場所は渡したときだけ書き換える） */
    resumeReview(id: number, input: { workplace: ReviewWorkplace | null; snapshot: string | null }): StoredReview {
      return toStored(reviews.update(id, { status: "in_progress", snapshot: input.snapshot, ...(input.workplace ? workplaceColumns(input.workplace) : {}) }));
    },
    /** 中断中（続きのために残す）か、中断して閉じた（もう続けない）にする */
    setStatus: (id: number, status: "interrupted" | "closed"): StoredReview => toStored(reviews.update(id, { status })),
    /** 完了にする（その回で報告・再指摘された指摘の数を固める。呼ぶ側でトランザクションを張る） */
    completeReview(id: number, completedAt: string): TaskReview {
      const count = (selectReportedCount.get(id) as { n: number }).n;
      return toReview(reviews.update(id, { status: "completed", finding_count: count, completed_at: completedAt }));
    },
  };
}
