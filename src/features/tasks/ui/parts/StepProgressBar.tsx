import "./StepProgressBar.css";
import { progressNameOf, progressRatioOf } from "@shared/tasks/steps";
import type { TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * 進みのバー（1 件の画面の「次にやること」の枠。一覧の行は背景に塗る RowProgress。バーを出す状態（progressRatioOf）で数えるものがあるときだけ）。
 * 数（5/12）は横に残すので、バーは見るだけ（読み上げには、状態で決まる数えているもの（progressNameOf）の名前と数を渡す）
 */
export function StepProgressBar({
  task,
  className,
}: {
  task: Pick<TaskSummary, "state" | "steps_checked" | "steps_total"> & Partial<Pick<TaskSummary, "steps_list">>;
  className?: string;
}) {
  const ratio = progressRatioOf(task.state, task.steps_checked, task.steps_total);
  if (ratio === null) return null;
  const name = `${progressNameOf(task.state, task.steps_list ?? null) ?? "ステップ"}の進み`;
  return (
    <span
      className={cx("task-progress", className)}
      role="progressbar"
      aria-label={name}
      aria-valuemin={0}
      aria-valuemax={task.steps_total}
      aria-valuenow={task.steps_checked}
      aria-valuetext={`${task.steps_checked}/${task.steps_total}`}
    >
      <span className="task-progress-fill" style={{ width: `${Math.round(ratio * 100)}%` }} />
    </span>
  );
}
