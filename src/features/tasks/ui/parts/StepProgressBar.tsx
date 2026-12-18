import "./StepProgressBar.css";
import { progressNameOf, progressRatioOf } from "@shared/tasks/steps";
import type { TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * 進みのバー（一覧の行の下の端と、1 件の画面の欄の見出しの下。バーを出す状態（progressRatioOf）で数えるものがあるときだけ）。
 * 数（5/12）は横に残すので、バーは見るだけ（読み上げには数を渡す）。label は読み上げの名前（省けば、状態で決まる数えているもの（progressNameOf）の進み）
 */
export function StepProgressBar({
  task,
  className,
  label,
}: {
  task: Pick<TaskSummary, "state" | "steps_checked" | "steps_total"> & Partial<Pick<TaskSummary, "steps_list">>;
  className?: string;
  label?: string;
}) {
  const ratio = progressRatioOf(task.state, task.steps_checked, task.steps_total);
  if (ratio === null) return null;
  const name = label ?? `${progressNameOf(task.state, task.steps_list ?? null) ?? "ステップ"}の進み`;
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
