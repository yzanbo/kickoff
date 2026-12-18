// ステップの回と 2 つのリスト（実行・レビュー）の決まり。進みの数え方をコア（一覧の数・実装待ちにできるか）・画面（ステップの欄）・AI の文で同じにする
import type { TaskState } from "@shared/chat/chatTask";

/** ステップの種類（run = 実行のリスト・review = レビューのリスト。レビューのリストはレビュー中に AI が見る観点を書く） */
export const STEP_KINDS = ["run", "review"] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const STEP_KIND_LABELS: Record<StepKind, string> = { run: "実行", review: "レビュー" };

/** 回と種類を持つステップ（TaskStep と控えの行のどちらも渡せるよう、使う項目だけ） */
interface RoundStep {
  round: number;
  kind: StepKind;
  checked_at: string | null;
}

/** 進みに数えるリスト（実装後レビュー中はレビューのリスト、ほかは実行のリスト。どちらもいまの回だけを数える） */
export const progressKindOf = (state: TaskState): StepKind => (state === "impl_reviewing" ? "review" : "run");

/**
 * 進みのバーの割合（0〜1）。出すのは作業を進めている状態（実装中・実装後レビュー中・実装後レビュー修正中）で、数える項目があるときだけ（ほかは null）。
 * 実装待ちはいつも 0・完了はいつも満タンでバーの意味がないため。割合はチェック・対応済みの数で、かかる時間の目安ではない
 */
export function progressRatioOf(state: TaskState, checked: number, total: number): number | null {
  if (state !== "implementing" && state !== "impl_reviewing" && state !== "impl_review_fixing") return null;
  return total > 0 ? Math.min(1, Math.max(0, checked / total)) : null;
}

/** 完了条件の行か（実行のリストの最後の行。レビューのリストにはない）。index はリストの中の位置、count はリストの行の数 */
export const isGoalStep = (kind: StepKind, index: number, count: number): boolean => kind === "run" && index === count - 1;

/** その回のそのリスト（並びは渡した順のまま） */
export const stepsIn = <S extends RoundStep>(steps: readonly S[], round: number, kind: StepKind): S[] => steps.filter((s) => s.round === round && s.kind === kind);

/** チェックした数と全部の数 */
export const countSteps = (steps: readonly Pick<RoundStep, "checked_at">[]): { checked: number; total: number } => ({
  checked: steps.filter((s) => s.checked_at !== null).length,
  total: steps.length,
});

/** いまの回の、進みに数えるリストの数（一覧の 5/12・取り込み待ちの控えの進み） */
export const progressCounts = (steps: readonly RoundStep[], round: number, state: TaskState): { checked: number; total: number } =>
  countSteps(stepsIn(steps, round, progressKindOf(state)));

/** 1 つの回の 2 つのリスト */
export interface StepRound<S> {
  round: number;
  run: S[];
  review: S[];
}

/** 回の 2 つのリストの数（「実行 5/5・レビュー 3/3」。ステップのないリストは省く。前の回をたたんで見せる見出し・AI の文） */
export function roundSummary(r: StepRound<RoundStep>): string {
  return STEP_KINDS.flatMap((kind) => {
    const { checked, total } = countSteps(r[kind]);
    return total > 0 ? [`${STEP_KIND_LABELS[kind]} ${checked}/${total}`] : [];
  }).join("・");
}

/** 回ごとのステップ（古い回から。いまの回はステップがなくても入れ、前の回はステップのあるものだけ） */
export function stepRounds<S extends RoundStep>(steps: readonly S[], current: number): StepRound<S>[] {
  const rounds = new Set([...steps.map((s) => s.round).filter((r) => r < current), current]);
  return [...rounds].sort((a, b) => a - b).map((round) => ({ round, run: stepsIn(steps, round, "run"), review: stepsIn(steps, round, "review") }));
}
