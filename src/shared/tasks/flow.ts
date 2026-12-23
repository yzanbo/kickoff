// タスクの流れの決まり（人がメニュー・ドラッグで入れる状態・AI が作業を終えたときの移り先・作業が全部済んだか・確かめがいまも押せるか）。
// コア・画面・AI のツールで同じものを使う（一覧の並び・大グループ・誰の番は @shared/chat/chatTask）
import { isAiTurnState, TASK_STATE_LABELS, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { reviewCheckingStateOf, reviewFallbackBackOf, reviewingSideOf } from "./reviews";
import { workListOf } from "./steps";
import type { CandidateState, ProposalPayload, TaskMoveVia, TaskSummary } from "./types";

/**
 * 人も AI も、どの状態からどの状態へも移せる（状態を移すことに前の状態の決まりはない）。ただし AI の番（青）の状態へは、
 * 人はメニュー・ドラッグでは入れない（青は AI が作業しているのを表すが、人が入れても作業する AI がいないため。入るのは AI に頼んだときだけ）。
 * 完了へ入るのは完了確認の画面から（doneEntryBlockReason）なので、完了も押せない。人がメニュー・ドラッグでその状態へ入れないときの理由（入れれば null）
 */
export function handMoveBlockReason(to: TaskState): string | null {
  if (to === "done") return DONE_ENTRY_NOTE;
  return isAiTurnState(to) ? AI_TURN_ENTRY_NOTE : null;
}

/** 青の状態の項目を押せない理由（状態のメニューに添える） */
export const AI_TURN_ENTRY_NOTE = "AI に頼むと入ります";

/**
 * 人がその移し方で状態へ入れないときの理由（入れれば null。コアが PATCH で確かめる）。メニュー・ドラッグは青と完了へ入れない（handMoveBlockReason）。
 * 知らせ・元に戻す・頼むボタンは青へも入れる（元に戻すのは作業を新しく始めるのではなく、頼むボタンは AI に頼むので）
 */
export const moveBlockReason = (to: TaskState, via: TaskMoveVia): string | null => (via === "menu" || via === "drag" ? handMoveBlockReason(to) : null);

/** 完了の項目を押せない理由（状態のメニュー・一覧のドラッグに添え、コアが人の移しを断るときも同じ文） */
export const DONE_ENTRY_NOTE = "完了確認の画面から完了にします";

/**
 * 完了へ入る道（closing = 片付けの手順の最後・undo = 元に戻す（back = 戻す先）・interrupt = レビューの中断（back = 戻る先）・other = そのほか）。
 * 道を足すときは、ここに種類を足して doneEntryBlockReason で決める
 */
export type DoneEntry =
  | { by: "closing"; from: TaskState }
  | { by: "undo"; from: TaskState; back: TaskState | null }
  | { by: "interrupt"; back: TaskState }
  | { by: "other" };

/**
 * 完了へ入れない理由（入れれば null）。人が結果を確かめた記録にするため、入れるのは完了確認の画面からの片付けの最後だけ。ほかに通すのは、前に人が
 * 確かめた完了へ戻すだけの 2 つ（取消を元に戻す・完了のタスクで始めたレビューを中断する）。人も AI も同じ
 */
export function doneEntryBlockReason(entry: DoneEntry): string | null {
  switch (entry.by) {
    case "closing":
      return entry.from === "done_checking" ? null : DONE_ENTRY_NOTE;
    case "undo":
      return entry.from === "cancelled" && entry.back === "done" ? null : DONE_ENTRY_NOTE;
    case "interrupt":
      return entry.back === "done" ? null : DONE_ENTRY_NOTE;
    case "other":
      return DONE_ENTRY_NOTE;
  }
}

/** レビュー中から、終えるか中断するか以外で移そうとしたときの理由（人の PATCH の 400） */
export const REVIEW_EXIT_ONLY = "レビュー中からは、終えて確認にするか、中断して戻すだけです";
/** 回が始まる前に人が確認へ移そうとしたときの理由（終える回がないので、件数を固められない） */
export const REVIEW_NOT_STARTED = "まだレビューを始めていないので、確認にはできません。中断して戻してください";

/**
 * 人がレビュー中（仕様・実装後）から移すときに止める理由（止めなければ null。コアが PATCH で確かめる）。抜けるのは 2 つだけ:
 * その側の確認へメニューで移す（回を終えて件数を固める。回が始まる前は終える回がないので止める）と、中断して入る前の状態へ戻す（via: undo。back は状態の履歴の最後の行の from）。
 * 自由に移せると、記録を終えたのか続きのために残したのかを、移した先から推し量るしかないため
 */
export function reviewExitBlockReason(from: TaskState, to: TaskState, via: TaskMoveVia, ctx: { started: boolean; back: TaskState }): string | null {
  const side = reviewingSideOf(from);
  if (side === null || to === from) return null;
  if (via === "menu" && to === reviewCheckingStateOf(side)) return ctx.started ? null : REVIEW_NOT_STARTED;
  return via === "undo" && to === ctx.back ? null : REVIEW_EXIT_ONLY;
}

/** 元に戻すボタンで、決まりの外へ戻そうとしたときの理由（人の PATCH の 400） */
export const UNDO_ONLY = "元に戻せるのは、レビューを中断して戻すときと、完了確認か、AI が完了・取消にしたタスクを、その前の状態へ戻すときだけです";

/**
 * 人が元に戻すボタン（via: undo）で移すときに止める理由（止めなければ null。コアが PATCH で確かめる）。戻せるのは 2 つだけ: レビュー中から中断して戻す
 * （reviewExitBlockReason が決める）と、片付けの知らせの出ている完了確認・完了・取消から、その前の状態（closingBack。知らせがなければ null）へ戻す
 * （［完了にしない］）。元に戻すは青へも入れ、修正の状態へ入っても ☑ を付けないので、ほかの移しには使わせない
 */
export function undoBlockReason(from: TaskState, to: TaskState, via: TaskMoveVia, closingBack: TaskState | null): string | null {
  if (via !== "undo" || to === from || reviewingSideOf(from) !== null) return null;
  return to === closingBack ? null : UNDO_ONLY;
}

/** レビュー中の状態のメニューの項目（移す先・移し方・文） */
export interface ReviewExitAction {
  to: TaskState;
  via: TaskMoveVia;
  label: string;
}

/** レビュー中の状態のメニュー（「終えて確認にする」と「中断して戻す」。回が始まる前は終える回がないので中断だけ。レビュー中でなければ null） */
export function reviewExitActionsOf(task: Pick<TaskSummary, "state" | "review_started" | "review_back_state">): ReviewExitAction[] | null {
  const side = reviewingSideOf(task.state);
  if (side === null) return null;
  const checking = reviewCheckingStateOf(side);
  const back = task.review_back_state ?? reviewFallbackBackOf(side);
  const finish: ReviewExitAction = { to: checking, via: "menu", label: `レビューを終えて、${TASK_STATE_LABELS[checking]}にする` };
  return [...(task.review_started ? [finish] : []), { to: back, via: "undo", label: `レビューを中断して、${TASK_STATE_LABELS[back]}に戻す` }];
}

/**
 * 次へ（AI が作業を終えたときの既定の移り先）。AI の番（青）の状態だけにある。AI への案内・ツールの説明・頼み方の既定の文の「A → B」と
 * 移す先は、この表から作る（写すと、流れを変えたときに古い移す先が残るため）
 */
const NEXT_STATES: Record<TaskState, TaskState | null> = {
  spec_writing: null,
  spec_reviewing: "spec_review_checking",
  spec_review_checking: null,
  spec_review_fixing: "spec_review_fixed",
  spec_review_fixed: null,
  design_writing: "design_checking",
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: "implementing",
  implementing: "impl_review_waiting",
  impl_review_waiting: null,
  impl_reviewing: "impl_review_checking",
  impl_review_checking: null,
  impl_review_fix_step_writing: "impl_review_fixing",
  impl_review_fixing: "impl_review_fixed",
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/** AI が作業を終えたときの既定の移り先（人の番・完了・取消は null。完了確認へも、人に頼まれたときだけ移す） */
export const nextStateOf = (state: TaskState): TaskState | null => NEXT_STATES[state];

/** 状態の名前と id（AI への文で、edit_task の state に渡す値が分かるように添える。「実装後レビュー待ち（impl_review_waiting）」） */
export const taskStateRef = (state: TaskState): string => `${TASK_STATE_LABELS[state]}（${state}）`;

/** 次へ移す組の並び（「実装中 → 実装後レビュー待ち」。AI の番の状態を流れの順に。AI への使い方の文で使う） */
export const nextMoveLines = (): string[] =>
  TASK_STATES.flatMap((state) => {
    const next = NEXT_STATES[state];
    return next === null ? [] : [`${TASK_STATE_LABELS[state]} → ${TASK_STATE_LABELS[next]}`];
  });

/**
 * ステップ作成から、書き終えて同じ種類のリストの作業中へ進んだ移しか（実装ステップ作成 → 実装中・実装後レビュー修正ステップ作成 → 実装後レビュー修正中）。
 * そのリストで作業を続けるので、作業場所・☑・リストを、ほかの状態から直に入ったときと分ける（workplace.ts・fixTargets.ts・stepListModel.ts）
 */
export const isStepsWrittenMove = (from: TaskState, to: TaskState): boolean => workListOf(from)?.stage === "writing" && NEXT_STATES[from] === to;

/** 作業の済み具合を決める数（要約の数。steps_* は状態で決まる進みで、実装中・実装後レビュー修正中はいまのリストのステップ） */
export type FinishCounts = Pick<TaskSummary, "state" | "steps_total" | "steps_checked" | "fix_selected_total" | "fix_selected_done">;

/** 作業の済み具合で見るもの（steps = いまのリスト（実装 N・修正 N）のステップ・fixes = ☑ の付いた指摘（修正の記録の対象）） */
export type FinishPart = "steps" | "fixes";

const FINISH_PART_NAMES: Record<FinishPart, string> = { steps: "ステップ", fixes: "☑ の付いた指摘" };

/**
 * 状態ごとに、作業が全部済んだかを見るもの（決まりのない状態は null）。実装中は「実装 N」のステップ、仕様レビュー修正中は ☑ の付いた指摘（ステップがないため）、
 * 実装後レビュー修正中は ☑ の付いた指摘と「修正 N」のステップの両方（片方だけで決めると、完了条件などの確かめのステップを飛ばすか、
 * 修正済みにし忘れた指摘を残したまま次へ進むため。並びは文の並びで、「☑ の付いた指摘とステップ」）
 */
const FINISH_PARTS: Record<TaskState, readonly FinishPart[] | null> = {
  spec_writing: null,
  spec_reviewing: null,
  spec_review_checking: null,
  spec_review_fixing: ["fixes"],
  spec_review_fixed: null,
  design_writing: null,
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: null,
  implementing: ["steps"],
  impl_review_waiting: null,
  impl_reviewing: null,
  impl_review_checking: null,
  impl_review_fix_step_writing: null,
  impl_review_fixing: ["fixes", "steps"],
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/**
 * 作業の済み具合（counts = 見るもののうち数えるもの（合計が 1 以上）の数・finished = 全部済んだときの移す先（次の状態）と文（数えたものの名前で
 * 「☑ の付いた指摘とステップが全部済みました」）。済んでいなければ null）
 */
export interface WorkFinish {
  counts: { part: FinishPart; name: string; done: number; total: number }[];
  finished: { to: TaskState; text: string } | null;
}

/**
 * 作業の済み具合（決まりのない状態は null）。「次にやること」の枠の「全部済みました」・AI への状態ごとの案内・check_step と update_finding のあとの案内が、
 * ここから引く。全部済んだのは、数えるものが 1 つ以上あり、それが全部済んだとき（数えるものがなければ済んでいない。実装後レビュー修正中で ☑ かステップの
 * 片方がなければ、もう片方だけで決める）
 */
export function workFinishOf(t: FinishCounts): WorkFinish | null {
  const parts = FINISH_PARTS[t.state];
  const to = NEXT_STATES[t.state];
  if (parts === null || to === null) return null;
  const counts = parts
    .map((part) => ({ part, name: FINISH_PART_NAMES[part], ...(part === "steps" ? { done: t.steps_checked, total: t.steps_total } : { done: t.fix_selected_done, total: t.fix_selected_total }) }))
    .filter((c) => c.total > 0);
  const finished = counts.length > 0 && counts.every((c) => c.done >= c.total);
  return { counts, finished: finished ? { to, text: `${counts.map((c) => c.name).join("と")}が全部済みました` } : null };
}

/** 確かめがいまも押せるかを決める、タスクと候補のいまの様子（ないものは null） */
export interface ProposalTarget {
  task: { state: TaskState } | null;
  candidate: { state: CandidateState } | null;
}

/** 確かめがいまも押せるか（出したあとで合わなくなったもの・なくした種類のものは押せない = 「済んでいます」） */
export function proposalApplies(payload: ProposalPayload, { task, candidate }: ProposalTarget): boolean {
  switch (payload.kind) {
    case "relink_chat":
      return task !== null;
    case "candidate_done":
    case "candidate_cancel":
      return candidate?.state === "open";
    case "confirm_steps":
    case "edit_steps":
    case "done":
    case "cancel":
    case "restore":
      // なくした種類（状態の確かめとステップを変える）。前に出したものは押しても動かさない（状態は AI が聞かずに移し、チェックのないステップは聞かずに直す）
      return false;
  }
}

/** ステップの進みの表示（5/12。ステップがなければ null） */
export function stepProgress(checked: number, total: number): string | null {
  return total > 0 ? `${checked}/${total}` : null;
}
