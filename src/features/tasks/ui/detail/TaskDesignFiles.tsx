import { DESIGN_FILE, taskFolderPath } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { taskDesignFiles } from "@/features/tasks/ui/fileTreeModel";

/**
 * 設計確認の知らせ: 次にすることの案内と、設計書・仕様書（設計の中で AI が先に直している）を開く行。ファイルはノートの一覧から探す
 * （AI が書いたら知らせ notes で一覧が読み直され、行が出る）。一覧を読み終わるまでは、「まだありません」が一瞬出ないように何も出さない
 */
export function TaskDesignFiles({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const shown = task.state === "design_checking" && !task.folder_missing;
  const list = useNoteList(projectId, shown);
  const open = useOpen();
  if (!shown || !list.data) return null;
  const { design, spec } = taskDesignFiles(list.data.entries, task.folder, task.name);
  return (
    <Notice look="boxed" className="task-notice task-notice-review" role="status">
      <span>
        {design === null ? `設計のファイル（${DESIGN_FILE}）がまだありません。` : "設計を読んで、よければ実行してください。直したい所はチャットで伝えてください。"}
      </span>
      {[design, spec].map(
        (file) =>
          file !== null && (
            <button key={file} type="button" className="link-button" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, file) })}>
              {file}を開く
            </button>
          ),
      )}
    </Notice>
  );
}
