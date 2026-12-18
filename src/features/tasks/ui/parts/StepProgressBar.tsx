import "./StepProgressBar.css";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { progressRatioOf } from "@shared/tasks/steps";
import type { TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * ステップの進みのバー（一覧の行の下の端と、1 件の画面の欄の見出しの下。実装中・レビュー中・実装後レビュー修正中で数えるものがあるときだけ）。
 * 数（5/12）は横に残すので、バーは見るだけ（読み上げには数を渡す）。label は読み上げの名前（省けば状態で決まる要約の進みの名前。
 * 実装後レビュー修正中の要約の進みは「直し N」のステップ）
 */
export function StepProgressBar({ task, className, label }: { task: Pick<TaskSummary, "state" | "steps_checked" | "steps_total">; className?: string; label?: string }) {
  const ratio = progressRatioOf(task.state, task.steps_checked, task.steps_total);
  if (ratio === null) return null;
  const name = label ?? (task.state === "impl_review_fixing" ? "直しのステップの進み" : reviewingSideOf(task.state) !== null ? "レビューの観点の進み" : "実装ステップの進み");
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
