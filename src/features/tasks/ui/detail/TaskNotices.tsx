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
 * フォルダが見つからない・実装ステップや選んだレビュー指摘が全部済んだ・再レビュー必須の知らせ
 */
export function TaskNotices({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const finishedSteps = allStepsChecked(task) ? stateActionsOf(task).find((a) => a.to === "review_waiting") : undefined;
  const finishedFix =
    task.state === "review_fixing" && task.fix_selected_total > 0 && task.fix_selected_done >= task.fix_selected_total
      ? stateActionsOf(task).find((a) => a.to === "review_waiting")
      : undefined;
  const moveBack = finishedSteps ?? finishedFix;
  return (
    <>
      {task.folder_missing && (
        <Notice look="boxed" className="task-notice" role="status">
          フォルダ「{task.folder}」が見つかりません。名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした（元の名前に戻すか、ゴミ箱から戻すと見つかります）。
        </Notice>
      )}
      {task.state === "review_waiting" && task.needs_re_review && (
        <Notice look="boxed" className="task-notice task-notice-review" role="status">
          レビュー指摘の修正後は、再レビューを済ませてから完了にしてください。
        </Notice>
      )}
      {moveBack && (
        <Notice look="boxed" className="task-notice task-notice-done" role="status">
          <span>{finishedFix ? "選んだレビュー指摘の対応が全部済みました。レビュー待ちに戻しますか？" : "実装ステップが全部チェック済みです。レビュー待ちにしますか？"}</span>
          <button type="button" className="btn btn-primary" data-size="sm" onClick={() => void moveTaskState(projectId, task, moveBack)}>
            {moveBack.label}
          </button>
        </Notice>
      )}
    </>
  );
}
