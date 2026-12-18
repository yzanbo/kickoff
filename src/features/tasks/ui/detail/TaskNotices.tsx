import "./TaskNotices.css";
import type { TaskSummary } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { editCancelReason, moveTaskState } from "@/features/tasks/ui/taskActions";
import { allStepsChecked, moveLockOf, stateActionsOf } from "@/features/tasks/ui/taskStateModel";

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
 * フォルダが見つからない・実装ステップや選んだレビュー指摘が全部済んだ・指摘を直したあとの再レビューの知らせ。
 * 全部済んだ知らせのボタンは、ロック中は押せず、乗せると作業中のチャットを出す（そのチャットが止まるまで人は移せず、押してもコアが断るため）
 */
export function TaskNotices({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const finishedSteps = allStepsChecked(task) ? stateActionsOf(task).find((a) => a.to === "impl_review_waiting") : undefined;
  const finishedFix =
    task.state === "impl_review_fixing" && task.fix_selected_total > 0 && task.fix_selected_done >= task.fix_selected_total
      ? stateActionsOf(task).find((a) => a.to === "impl_review_fixed")
      : undefined;
  const moveOn = finishedSteps ?? finishedFix;
  const blocked = moveLockOf(task);
  return (
    <>
      {task.folder_missing && (
        <Notice look="boxed" className="task-notice" role="status">
          フォルダ「{task.folder}」が見つかりません。名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした（元の名前に戻すか、ゴミ箱から戻すと見つかります）。
        </Notice>
      )}
      {task.state === "impl_review_fixed" && (
        <Notice look="boxed" className="task-notice task-notice-review" role="status">
          レビュー指摘を直しました。実装後レビューを頼むと、直したところを再レビューできます。
        </Notice>
      )}
      {moveOn && (
        <Notice look="boxed" className="task-notice task-notice-done" role="status">
          <span>{finishedFix ? "選んだレビュー指摘の対応が全部済みました。実装後レビュー修正済みにしますか？" : "実装ステップが全部チェック済みです。実装後レビュー待ちにしますか？"}</span>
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
