import { reviewFileName, taskFolderPath } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFile } from "@/features/tasks/ui/fileTreeModel";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";

/** 確認の状態の側（仕様レビュー確認・実装後レビュー確認。ほかは null） */
const checkingSideOf = (state: TaskSummary["state"]): ReviewSide | null => (state === "spec_review_checking" ? "spec" : state === "impl_review_checking" ? "impl" : null);

/** 確認の状態の側ごとの案内（未対応の指摘があるとき・ないとき） */
const TEXTS: Record<ReviewSide, { open: string; none: string }> = {
  spec: { open: "直すか、理由を添えて見送ってください。", none: "レビュー結果を確認してください。" },
  impl: { open: "指摘を選んで修正するか、理由を添えて見送ってください。", none: "レビュー結果を確認し、問題がなければ完了にしてください。" },
};

/**
 * レビュー確認の知らせ: AI のレビューのファイル（タスクのフォルダの直下の、その側のいちばん新しい「仕様レビュー N.md」「実装後レビュー N.md」。
 * 実装後レビューは古い「レビュー N.md」も）を開く行。ファイルはノートの一覧から探す（AI が書いたら知らせ notes で一覧が読み直され、行が出る）
 */
export function TaskReviewFile({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const side = checkingSideOf(task.state);
  const shown = side !== null && !task.folder_missing;
  const list = useNoteList(nav.projectId, shown);
  if (!shown || !list.data) return null;
  const file = taskReviewFile(list.data.entries, task.folder, side);
  if (file === null && task.total_findings_count === 0 && task.review_completed_count === 0) {
    return (
      <Notice look="boxed" className="task-notice task-notice-review" role="status">
        <span>AI のレビューのファイル（{reviewFileName(side, 1)}）やレビュー指摘がまだありません。</span>
      </Notice>
    );
  }
  return (
    <Notice look="boxed" className="task-notice task-notice-review" role="status">
      <span>{task.open_findings_count > 0 ? `未対応のレビュー指摘が ${task.open_findings_count} 件あります。${TEXTS[side].open}` : TEXTS[side].none}</span>
      {file !== null && (
        <button type="button" className="link-button" onClick={() => openNoteFrom(nav, taskFolderPath(task.folder, file))}>
          {file}を開く
        </button>
      )}
    </Notice>
  );
}
