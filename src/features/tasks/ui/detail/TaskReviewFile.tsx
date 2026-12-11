import { reviewFileName, taskFolderPath } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFile } from "@/features/tasks/ui/fileTreeModel";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";

/**
 * 確認待ちの知らせ: AI のレビューのファイル（タスクのフォルダの直下のいちばん新しい「レビュー N.md」）を開く行。
 * ファイルはノートの一覧から探す（AI が書いたら知らせ notes で一覧が読み直され、行が出る）
 */
export function TaskReviewFile({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const shown = task.state === "confirming" && !task.folder_missing;
  const list = useNoteList(nav.projectId, shown);
  if (!shown || !list.data) return null;
  const file = taskReviewFile(list.data.entries, task.folder);
  return (
    <Notice look="boxed" className="task-notice task-notice-review" role="status">
      {file === null ? (
        <span>AI のレビューのファイル（{reviewFileName(1)}）が、タスクのフォルダにありません。</span>
      ) : (
        <>
          <span>AI のレビューを読んで、完了にするか直すかを決めてください。</span>
          <button type="button" className="link-button" onClick={() => openNoteFrom(nav, taskFolderPath(task.folder, file))}>
            {file}を開く
          </button>
        </>
      )}
    </Notice>
  );
}
