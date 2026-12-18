import "./TaskNotices.css";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { editCancelReason, moveTaskState } from "@/features/tasks/ui/taskActions";
import { moveLockOf, stateActionsOf } from "@/features/tasks/ui/taskStateModel";
import { finishedNoticeOf } from "./taskNoticesModel";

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
 * フォルダが見つからない・ステップや直す指摘が全部済んだ（taskNoticesModel.ts）の知らせ。
 * 全部済んだ知らせのボタンは、ロック中は押せず、乗せると作業中のチャットを出す（そのチャットが止まるまで人は移せず、押してもコアが断るため）
 */
export function TaskNotices({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const finished = finishedNoticeOf(task);
  const moveOn = finished === null ? undefined : stateActionsOf(task).find((a) => a.to === finished.to);
  const blocked = moveLockOf(task);
  return (
    <>
      {task.folder_missing && (
        <Notice look="boxed" className="task-notice" role="status">
          フォルダ「{task.folder}」が見つかりません。名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした（元の名前に戻すか、ゴミ箱から戻すと見つかります）。
        </Notice>
      )}
      {finished && moveOn && (
        <Notice look="boxed" className="task-notice task-notice-done" role="status">
          <span>{finished.text}</span>
          <button
            type="button"
            className="btn btn-primary"
            data-size="sm"
            disabled={blocked !== null}
            data-tip={blocked ?? undefined}
            onClick={() => void moveTaskState(projectId, task, moveOn, "notice")}
          >
            {moveOn.label}
          </button>
        </Notice>
      )}
    </>
  );
}
