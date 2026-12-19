// レビューの観点（task_review_viewpoints）の店。並びはレビューごと（0 始まり）
import type { DatabaseSync } from "node:sqlite";
import type { ReviewPart, TaskReviewViewpoint } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewViewpointsTable } from "@/features/tasks/core/tables";

type ViewpointRow = ReturnType<ReturnType<typeof taskReviewViewpointsTable.on>["list"]>[number];

/** 進みに数える観点の数とチェックした数 */
export type ViewpointCount = { total: number; checked: number };

/** 書く観点（部分は実装後レビューだけ。仕様レビューは null） */
export interface ViewpointInput {
  text: string;
  part: ReviewPart | null;
}

/** 控えから戻す観点（並びは渡した順） */
export interface RestoredViewpoint extends ViewpointInput {
  checked_at: string | null;
  checked_by: Actor | null;
}

const toViewpoint = ({ id, review_id, part, text, checked_at, checked_by }: ViewpointRow): TaskReviewViewpoint => ({ id, review_id, part, text, checked_at, checked_by });

export function createViewpointStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const viewpoints = taskReviewViewpointsTable.on(db);
  // 数えるのは、レビュー中の側の、まだ終えていない記録（進行中か中断中。側ごとに 1 つまで）の観点だけ
  const COUNTS =
    "SELECT v.task_id, COUNT(*) AS total, COUNT(v.checked_at) AS checked FROM task_review_viewpoints v JOIN task_reviews r ON r.id = v.review_id JOIN tasks t ON t.id = v.task_id" +
    " WHERE r.status IN ('in_progress', 'interrupted') AND r.side = CASE t.state WHEN 'spec_reviewing' THEN 'spec' WHEN 'impl_reviewing' THEN 'impl' END";
  const selectCounts = db.prepare(`${COUNTS} AND t.project_id = ? GROUP BY v.task_id`);
  const selectCountOf = db.prepare(`${COUNTS} AND t.id = ? GROUP BY v.task_id`);
  const deleteUnchecked = db.prepare("DELETE FROM task_review_viewpoints WHERE review_id = ? AND checked_at IS NULL");

  return {
    /** タスクの観点（レビューごとに並びの順） */
    listViewpoints: (taskId: number): TaskReviewViewpoint[] => viewpoints.list("task_id = ?", [taskId]).map(toViewpoint),
    /** そのタスクの観点か（ほかのタスクのものは undefined） */
    getViewpoint(taskId: number, id: number): TaskReviewViewpoint | undefined {
      const row = viewpoints.get(id);
      return row && row.task_id === taskId ? toViewpoint(row) : undefined;
    },
    /** レビューに足す（after の後ろ。null なら先頭、省けばいちばん下） */
    addViewpoint(taskId: number, reviewId: number, input: ViewpointInput, after?: number | null): TaskReviewViewpoint {
      return tx(db, () => {
        const row = viewpoints.insert({ task_id: taskId, review_id: reviewId, part: input.part, text: input.text, created_at: clock.iso() });
        if (after !== undefined) {
          const ids = viewpoints.list("review_id = ?", [reviewId]).map((v) => v.id).filter((id) => id !== row.id);
          ids.splice(after === null ? 0 : ids.indexOf(after) + 1, 0, row.id);
          viewpoints.reorder(ids, reviewId);
        }
        return toViewpoint(viewpoints.get(row.id)!);
      });
    },
    setViewpointText: (id: number, text: string): TaskReviewViewpoint => toViewpoint(viewpoints.update(id, { text })),
    /** チェックを入れる（by）・外す（null） */
    checkViewpoint: (id: number, by: Actor | null): TaskReviewViewpoint => toViewpoint(viewpoints.update(id, { checked_at: by ? clock.iso() : null, checked_by: by })),
    removeViewpoint: (id: number): boolean => viewpoints.remove(id),
    /** レビューの ☐ の観点を items で書き直す（☑ は並びのまま残し、その後ろに並べる。どこまで見たかの記録を消さないため） */
    replaceUnchecked(taskId: number, reviewId: number, items: readonly ViewpointInput[]): TaskReviewViewpoint[] {
      return tx(db, () => {
        deleteUnchecked.run(reviewId);
        viewpoints.reorder([], reviewId);
        const at = clock.iso();
        for (const item of items) viewpoints.insert({ task_id: taskId, review_id: reviewId, part: item.part, text: item.text, created_at: at });
        return viewpoints.list("review_id = ?", [reviewId]).map(toViewpoint);
      });
    },
    /** タスクごとの、進みに数える観点の数（ないタスクは入らない） */
    counts(projectId: number): Map<number, ViewpointCount> {
      return new Map((selectCounts.all(projectId) as ({ task_id: number } & ViewpointCount)[]).map((r) => [r.task_id, { total: r.total, checked: r.checked }]));
    },
    /** 1 つのタスクの、進みに数える観点の数（なければ undefined） */
    countOf(taskId: number): ViewpointCount | undefined {
      const r = selectCountOf.get(taskId) as ViewpointCount | undefined;
      return r && { total: r.total, checked: r.checked };
    },
    /** 控えから戻す（レビューの ID ごとに、並びは渡した順） */
    restore(taskId: number, reviewId: number, list: readonly RestoredViewpoint[], createdAt: string): void {
      for (const v of list) {
        viewpoints.insert({ task_id: taskId, review_id: reviewId, part: v.part, text: v.text, checked_at: v.checked_at, checked_by: v.checked_at ? v.checked_by : null, created_at: createdAt });
      }
    },
  };
}

