// ステップのリスト（実装 N・直し N）とレビューの観点の決まり。リストの名前・いまのリスト・進みの数え方を、
// コア（一覧の数・AI の文）・画面（ステップの欄）で同じにする
import type { TaskState } from "@shared/chat/chatTask";

/** ステップの種類（run = 実装 N・直し N のリストの行・review = レビューの観点。観点はまだリストを持たず、回（round）ごとにまとまる） */
export const STEP_KINDS = ["run", "review"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** ステップのリストの種類（impl = 実装 N・fix = 直し N。実装ステップ作成・実装後レビュー修正ステップ作成に入るたびに作る） */
export const STEP_LIST_KINDS = ["impl", "fix"] as const;
export type StepListKind = (typeof STEP_LIST_KINDS)[number];
export const STEP_LIST_KIND_LABELS: Record<StepListKind, string> = { impl: "実装", fix: "直し" };

/** ステップのリスト（作った順に並べる。いまのリストは、最後に使い始めたもの = used_at がいちばん新しいもの） */
export interface TaskStepList {
  id: number;
  kind: StepListKind;
  /** 種類ごとの番号（1 から） */
  number: number;
  /** 直しのリストの、直す指摘（修正対象の印が付いた未対応の指摘）の数。作った・使い回したときに数える（実装のリストは null） */
  finding_count: number | null;
  created_at: string;
  /** いまのリストにした時刻（作ったときと、状態に入ってこのリストを選んだとき（使い回しも）に進める） */
  used_at: string;
  /** 確定した時刻（null = 確定前。実装中・実装後レビュー修正中に入ったときに入る。そのリストで作業を始めた記録で、書き換えは止めない） */
  confirmed_at: string | null;
}

/** 進みに数えるもの（実装後レビュー中はいまの回のレビューの観点、ほかはいまのリストの行） */
export const progressKindOf = (state: TaskState): StepKind => (state === "impl_reviewing" ? "review" : "run");

/**
 * 進みのバーの割合（0〜1）。出すのは作業を進めている状態（実装中・実装後レビュー中・実装後レビュー修正中）で、数える項目があるときだけ（ほかは null）。
 * 実装待ちはいつも 0・完了はいつも満タンでバーの意味がないため。割合はチェック・対応済みの数で、かかる時間の目安ではない
 */
export function progressRatioOf(state: TaskState, checked: number, total: number): number | null {
  if (state !== "implementing" && state !== "impl_reviewing" && state !== "impl_review_fixing") return null;
  return total > 0 ? Math.min(1, Math.max(0, checked / total)) : null;
}

/** リストの名前（「実装 2」「直し 1」） */
export const stepListName = (list: Pick<TaskStepList, "kind" | "number">): string => `${STEP_LIST_KIND_LABELS[list.kind]} ${list.number}`;

/** リストの名前と、直しのリストなら直す指摘の数（「直し 1（指摘 3 件）」） */
export const stepListTitle = (list: Pick<TaskStepList, "kind" | "number" | "finding_count">): string =>
  list.kind === "fix" && list.finding_count !== null ? `${stepListName(list)}（指摘 ${list.finding_count} 件）` : stepListName(list);

/**
 * いまのリスト（最後に使い始めたもの。実装でも直しでも。リストがなければ null）。同じ時刻なら後に作ったもの
 * （作った順の新しさで決めると、直しのあとに前の実装のリストの続きをするとき、足す先・開くリスト・進みが直しのリストのままになるため）
 */
export const currentStepList = <L extends Pick<TaskStepList, "id" | "used_at">>(lists: readonly L[]): L | null =>
  lists.reduce<L | null>((cur, list) => (cur === null || list.used_at > cur.used_at || (list.used_at === cur.used_at && list.id > cur.id) ? list : cur), null);

/** そのリストの行（並びは渡した順のまま） */
export const stepsOfList = <S extends { list_id: number | null }>(steps: readonly S[], listId: number): S[] => steps.filter((s) => s.list_id === listId);

/** その回のレビューの観点（リストを持たない review の行。並びは渡した順のまま） */
export const reviewStepsIn = <S extends { round: number; kind: StepKind; list_id: number | null }>(steps: readonly S[], round: number): S[] =>
  steps.filter((s) => s.kind === "review" && s.list_id === null && s.round === round);

/** チェックした数と全部の数 */
export const countSteps = (steps: readonly { checked_at: string | null }[]): { checked: number; total: number } => ({
  checked: steps.filter((s) => s.checked_at !== null).length,
  total: steps.length,
});

/** リストの要約（「実装 1（3/3）」「直し 1（指摘 2 件・1/2）」。前のリストをたたんで見せる AI の文） */
export function stepListSummary(list: Pick<TaskStepList, "kind" | "number" | "finding_count">, steps: readonly { checked_at: string | null }[]): string {
  const { checked, total } = countSteps(steps);
  const findings = list.kind === "fix" && list.finding_count !== null ? `指摘 ${list.finding_count} 件・` : "";
  return `${stepListName(list)}（${findings}${checked}/${total}）`;
}
