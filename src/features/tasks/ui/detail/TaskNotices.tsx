import "./TaskNotices.css";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { editCancelReason } from "@/features/tasks/ui/taskActions";

/** 取消の理由（状態のすぐ下。直せる。書かれていなければ「理由が書かれていません［書く］」） */
export function CancelReason({ projectId, task }: { projectId: number; task: TaskSummary }) {
  if (task.state !== "cancelled") return null;
  return (
    <div className="task-cancel">
      <span className="task-cancel-label muted small">取消の理由</span>
      {task.cancel_reason ? <p className="task-cancel-text">{task.cancel_reason}</p> : <p className="task-cancel-text muted">理由が書かれていません</p>}
      <button type="button" className="link-button small" onClick={() => void editCancelReason(projectId, task)}>
        {task.cancel_reason ? "直す" : "書く"}
      </button>
    </div>
  );
}

/** フォルダが見つからない知らせ */
export function FolderMissingNotice({ task }: { task: TaskSummary }) {
  if (!task.folder_missing) return null;
  return (
    <Notice look="boxed" className="task-notice" role="status">
      フォルダ「{task.folder}」が見つかりません。名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした（元の名前に戻すか、ゴミ箱から戻すと見つかります）。
    </Notice>
  );
}
