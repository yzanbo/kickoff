// 1 件の画面のステップの欄の計算: いまの回の 2 つのリスト・たたんだ前の回・リストの見出し・1 つのリストの中の並べ替え
import { stepProgress } from "@shared/tasks/flow";
import { countSteps, roundSummary, STEP_KIND_LABELS, stepRounds, type StepKind, type StepRound } from "@shared/tasks/steps";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";

export interface StepsView {
  current: StepRound<TaskStep>;
  /** 前の回（古い順。たたんで見せる） */
  past: { round: number; label: string; steps: StepRound<TaskStep> }[];
  /** いまの回の見出し（回が 1 つなら null = 出さない） */
  roundHead: string | null;
}

/** 欄に出す回（いまの回を詳しく、前の回は「1 回目（実行 5/5・レビュー 3/3）」の見出しでたたむ） */
export function stepsViewOf(detail: Pick<TaskDetail, "task" | "steps">): StepsView {
  const rounds = stepRounds(detail.steps, detail.task.round);
  const current = rounds.at(-1) ?? { round: detail.task.round, run: [], review: [] };
  const past = rounds.slice(0, -1).map((r) => ({ round: r.round, label: `${r.round} 回目（${roundSummary(r)}）`, steps: r }));
  return { current, past, roundHead: rounds.length > 1 ? `${current.round} 回目` : null };
}

/** リストの見出し（「実行 2/5」。ステップがなければ数を付けない） */
export function listHeadOf(kind: StepKind, steps: readonly TaskStep[]): string {
  const { checked, total } = countSteps(steps);
  const progress = stepProgress(checked, total);
  return progress ? `${STEP_KIND_LABELS[kind]} ${progress}` : STEP_KIND_LABELS[kind];
}

/** 1 つのリストの並べ替えを、タスクの全部のステップに当てる（ids のステップの場所に ids の順で入れ直し、ほかのリストの場所は変えない） */
export function reorderInList(steps: readonly TaskStep[], ids: readonly number[]): TaskStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const moved = ids.flatMap((id) => byId.get(id) ?? []);
  const inList = new Set(moved.map((s) => s.id));
  let next = 0;
  return steps.map((s) => (inList.has(s.id) ? (moved.at(next++) ?? s) : s));
}
