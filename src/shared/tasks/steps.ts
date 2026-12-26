// ステップのリスト（実装 N・修正 N）の決まり。リストの名前・いまのリスト・進みの数え方を、
// コア（一覧の数・AI の文）・画面（ステップの欄）で同じにする
import { ratioOf } from "@shared/chat/chatProgress";
import type { TaskState } from "@shared/chat/chatTask";
import { REVIEW_SIDE_LABELS, reviewingSideOf } from "./reviews";

/** ステップのリストの種類（impl = 実装 N・fix = 修正 N。実装ステップ作成・実装後レビュー修正ステップ作成に入るたびに作る） */
export const STEP_LIST_KINDS = ["impl", "fix"] as const;
export type StepListKind = (typeof STEP_LIST_KINDS)[number];
export const STEP_LIST_KIND_LABELS: Record<StepListKind, string> = { impl: "実装", fix: "修正" };

/** ステップのリスト（作った順に並べる。いまのリストは、最後に使い始めたもの = used_at がいちばん新しいもの） */
export interface TaskStepList {
  id: number;
  kind: StepListKind;
  /** 種類ごとの番号（1 から） */
  number: number;
  /** 修正のリストの、直す指摘（☑ の付いた指摘。どれも未対応）の数。作った・使い回したときに数える（実装のリストは null） */
  finding_count: number | null;
  created_at: string;
  /** いまのリストにした時刻（作ったときと、状態に入ってこのリストを選んだとき（使い回しも）に進める） */
  used_at: string;
  /** 確定した時刻（null = 確定前。実装中・実装後レビュー修正中に入ったときに入る。そのリストで作業を始めた記録で、書き換えは止めない） */
  confirmed_at: string | null;
}

/** 作業のリストを持つ状態での、リストの種類と役目（writing = ステップ作成。入るたびにリストを作り、AI がステップを書く・working = 作業中。そのリストの続きで作業する） */
export interface WorkList {
  kind: StepListKind;
  stage: "writing" | "working";
}

/**
 * 状態ごとの作業のリスト（実装・修正のステップ作成と作業中だけ。ほかは null。仕様の側の状態にはリストを作らない）。状態に入ったときに作る・使うリスト
 * （stepListModel.ts の listOnEnter）・進みに数えるリスト・実装の作業場所を記録する状態は、どれもここから引く。ステップ作成から進む先は次の状態（flow.ts）
 */
const WORK_LISTS: Record<TaskState, WorkList | null> = {
  spec_writing: null,
  spec_reviewing: null,
  spec_review_checking: null,
  spec_review_fixing: null,
  spec_review_fixed: null,
  design_writing: null,
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: { kind: "impl", stage: "writing" },
  implementing: { kind: "impl", stage: "working" },
  impl_review_waiting: null,
  impl_reviewing: null,
  impl_review_checking: null,
  impl_review_fix_step_writing: { kind: "fix", stage: "writing" },
  impl_review_fixing: { kind: "fix", stage: "working" },
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/** その状態の作業のリスト（持たない状態は null） */
export const workListOf = (state: TaskState): WorkList | null => WORK_LISTS[state];

/** ステップ作成の状態（実装ステップ作成・実装後レビュー修正ステップ作成。入るたびにリストを作り、AI がステップを書く） */
export const isStepWritingState = (state: TaskState): boolean => WORK_LISTS[state]?.stage === "writing";

/**
 * 進みに数えるもの（viewpoints = レビュー中の側の、まだ終えていないレビューの観点・fix_targets = 修正の記録の対象の指摘（仕様レビュー修正中はステップがないため）・
 * list = いまのリスト（最後に使い始めたもの）の行）
 */
export type ProgressKind = "viewpoints" | "fix_targets" | "list";

/**
 * 状態ごとの、一覧の行の進み（null = 出さない・bar = 進みのバーも出す）。AI が進めている作業を数え、人の番では直前の作業の結果（最後のリスト）を見せる。
 * 仕様作成・仕様レビュー確認・仕様レビュー修正済み・設計の 2 つ・実装待ちは次のリストを書く前なので、やり直しで前の「実装 N」が残っていても出さない。
 * バーは作業を進めている状態だけ（ステップ作成は書いている途中で、待ち・確認・完了は動かないので、割合の意味がないため）
 */
const PROGRESS: Record<TaskState, { kind: ProgressKind; bar: boolean } | null> = {
  spec_writing: null,
  spec_reviewing: { kind: "viewpoints", bar: true },
  spec_review_checking: null,
  spec_review_fixing: { kind: "fix_targets", bar: true },
  spec_review_fixed: null,
  design_writing: null,
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: { kind: "list", bar: false },
  implementing: { kind: "list", bar: true },
  impl_review_waiting: { kind: "list", bar: false },
  impl_reviewing: { kind: "viewpoints", bar: true },
  impl_review_checking: { kind: "list", bar: false },
  impl_review_fix_step_writing: { kind: "list", bar: false },
  impl_review_fixing: { kind: "list", bar: true },
  impl_review_fixed: { kind: "list", bar: false },
  done_checking: { kind: "list", bar: false },
  done: { kind: "list", bar: false },
  cancelled: { kind: "list", bar: false },
};

/** その状態で進みに数えるもの（出さない状態は null。コアの要約・控えの進みと画面が同じ決まりを読む） */
export const progressKindOf = (state: TaskState): ProgressKind | null => PROGRESS[state]?.kind ?? null;

/**
 * いまのリストを、その状態の進みに数えるか。AI が進めている作業のリストの種類が決まっている状態（作業のリストを持つ状態）では、いまのリストが違う種類なら
 * 数えない（古い Kickoff から移した修正中のタスクには修正のリストがなく、いまのリストが済んだ「実装 N」になる。それを数えると、直す前から全部済んだように
 * 見えるため）。人の番は直前の作業の結果なので、どちらでも数える
 */
export const progressCountsList = (state: TaskState, kind: StepListKind): boolean => {
  const want = WORK_LISTS[state]?.kind;
  return want === undefined || want === kind;
};

/** 進みの割合を出す状態か（作業を進めている状態だけ） */
export const showsProgressBar = (state: TaskState): boolean => PROGRESS[state]?.bar === true;

/** 進みのバーの割合（0〜1。バーを出す状態で、数える項目があるときだけ。ほかは null）。割合はチェック・対応済みの数で、かかる時間の目安ではない */
export const progressRatioOf = (state: TaskState, checked: number, total: number): number | null => (showsProgressBar(state) ? ratioOf(checked, total) : null);

/**
 * 進みに数えているものの名前（「実装 2 のステップ」「仕様レビューの観点」「直す指摘」。list = 数えているリストの種類と番号で、分からなければ「ステップ」。
 * 出さない状態は null）。一覧の行の乗せた文と、バーの読み上げの名前
 */
export function progressNameOf(state: TaskState, list: Pick<TaskStepList, "kind" | "number"> | null): string | null {
  const side = reviewingSideOf(state);
  switch (progressKindOf(state)) {
    case "viewpoints":
      return side && `${REVIEW_SIDE_LABELS[side]}の観点`;
    case "fix_targets":
      return "直す指摘";
    case "list":
      return list ? `${stepListName(list)} のステップ` : "ステップ";
    case null:
      return null;
  }
}

/** リストの名前（「実装 2」「修正 1」） */
export const stepListName = (list: Pick<TaskStepList, "kind" | "number">): string => `${STEP_LIST_KIND_LABELS[list.kind]} ${list.number}`;

/** リストの名前と、修正のリストなら直す指摘の数（「修正 1（指摘 3 件）」） */
export const stepListTitle = (list: Pick<TaskStepList, "kind" | "number" | "finding_count">): string =>
  list.kind === "fix" && list.finding_count !== null ? `${stepListName(list)}（指摘 ${list.finding_count} 件）` : stepListName(list);

/**
 * いまのリスト（最後に使い始めたもの。実装でも修正でも。リストがなければ null）。同じ時刻なら後に作ったもの
 * （作った順の新しさで決めると、修正のあとに前の実装のリストの続きをするとき、足す先・開くリスト・進みが修正のリストのままになるため）
 */
export const currentStepList = <L extends Pick<TaskStepList, "id" | "used_at">>(lists: readonly L[]): L | null =>
  lists.reduce<L | null>((cur, list) => (cur === null || list.used_at > cur.used_at || (list.used_at === cur.used_at && list.id > cur.id) ? list : cur), null);

/** そのリストの行（並びは渡した順のまま） */
export const stepsOfList = <S extends { list_id: number | null }>(steps: readonly S[], listId: number): S[] => steps.filter((s) => s.list_id === listId);

/** チェックした数と全部の数 */
export const countSteps = (steps: readonly { checked_at: string | null }[]): { checked: number; total: number } => ({
  checked: steps.filter((s) => s.checked_at !== null).length,
  total: steps.length,
});

/** リストの要約（「実装 1（3/3）」「修正 1（指摘 2 件・1/2）」。前のリストをたたんで見せる AI の文） */
export function stepListSummary(list: Pick<TaskStepList, "kind" | "number" | "finding_count">, steps: readonly { checked_at: string | null }[]): string {
  const { checked, total } = countSteps(steps);
  const findings = list.kind === "fix" && list.finding_count !== null ? `指摘 ${list.finding_count} 件・` : "";
  return `${stepListName(list)}（${findings}${checked}/${total}）`;
}
