import { reviewFileName, taskFolderPath } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFile } from "@/features/tasks/ui/fileTreeModel";
import { reviewCheckNoticeText } from "./taskNoticesModel";

/** 確認の状態の側（仕様レビュー確認・実装後レビュー確認。ほかは null） */
const checkingSideOf = (state: TaskSummary["state"]): ReviewSide | null => (state === "spec_review_checking" ? "spec" : state === "impl_review_checking" ? "impl" : null);

/**
 * レビュー確認の知らせ: 直す範囲の未対応の数の案内（reviewCheckNoticeText）と、AI のレビューのファイル（タスクのフォルダの直下の、その側のいちばん新しい
 * 「仕様レビュー N.md」「実装後レビュー N.md」。実装後レビューは古い「レビュー N.md」も）を開く行。ファイルはノートの一覧から探す
 * （AI が書いたら知らせ notes で一覧が読み直され、行が出る）
 */
export function TaskReviewFile({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const side = checkingSideOf(task.state);
  const shown = side !== null && !task.folder_missing;
  const list = useNoteList(projectId, shown);
  const open = useOpen();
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
      <span>{reviewCheckNoticeText(side, task)}</span>
      {file !== null && (
        <button type="button" className="link-button" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, file) })}>
          {file}を開く
        </button>
      )}
    </Notice>
  );
}
