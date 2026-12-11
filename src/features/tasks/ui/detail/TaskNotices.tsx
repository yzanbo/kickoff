import "./TaskNotices.css";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { editCancelReason, moveTaskState } from "@/features/tasks/ui/taskActions";
import { allStepsChecked, stateActionsOf } from "@/features/tasks/ui/taskStateModel";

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

/**
 * フォルダが見つからない・ステップが全部済んだ（実行中のとき「完了にしますか？」。自動では完了にしない）の知らせ。
 * doneProposed: AI の完了にする確かめが押されるのを待っている（そのカードで聞くので、ここでは重ねて聞かない）
 */
export function TaskNotices({ projectId, task, doneProposed }: { projectId: number; task: TaskSummary; doneProposed: boolean }) {
  const done = allStepsChecked(task) && !doneProposed ? stateActionsOf(task).find((a) => a.kind === "done") : undefined;
  return (
    <>
      {task.folder_missing && (
        <Notice look="boxed" className="task-notice" role="status">
          フォルダ「{task.folder}」が見つかりません。名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした（元の名前に戻すか、ゴミ箱から戻すと見つかります）。
        </Notice>
      )}
      {done && (
        <Notice look="boxed" className="task-notice task-notice-done" role="status">
          <span>ステップが全部チェック済みです。完了にしますか？</span>
          <button type="button" className="btn btn-primary" data-size="sm" onClick={() => void moveTaskState(projectId, task, done, { confirmed: true })}>
            完了にする
          </button>
        </Notice>
      )}
    </>
  );
}
