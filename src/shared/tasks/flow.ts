// タスクの流れの決まり（人がメニュー・ドラッグで入れる状態・AI が作業を終えたときの移り先・確かめがいまも押せるか）。
// コア・画面・AI のツールで同じものを使う（一覧の並び・大グループ・誰の番は @shared/chat/chatTask）
import { isAiTurnState, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { reviewCheckingStateOf, reviewFallbackBackOf, reviewingSideOf } from "./reviews";
import type { CandidateState, ProposalPayload, TaskMoveVia, TaskSummary } from "./types";

/**
 * 人も AI も、どの状態からどの状態へも移せる（状態を移すことに前の状態の決まりはない）。ただし AI の番（青）の状態へは、
 * 人はメニュー・ドラッグでは入れない（青は AI が作業しているのを表すが、人が入れても作業する AI がいないため。入るのは AI に頼んだときだけ）。
 * 人がメニュー・ドラッグでその状態へ入れないときの理由（入れれば null）
 */
export function handMoveBlockReason(to: TaskState): string | null {
  return isAiTurnState(to) ? AI_TURN_ENTRY_NOTE : null;
}

/** 青の状態の項目を押せない理由（状態のメニューに添える） */
export const AI_TURN_ENTRY_NOTE = "AI に頼むと入ります";

/**
 * 人がその移し方で状態へ入れないときの理由（入れれば null。コアが PATCH で確かめる）。メニュー・ドラッグは青へ入れない（handMoveBlockReason）。
 * 知らせ・元に戻す・頼むボタンは青へも入れる（元に戻すのは作業を新しく始めるのではなく、頼むボタンは AI に頼むので）
 */
export const moveBlockReason = (to: TaskState, via: TaskMoveVia): string | null => (via === "menu" || via === "drag" ? handMoveBlockReason(to) : null);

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
 * 次へ（AI が作業を終えたときの既定の移り先）。AI の番（青）の状態だけにある: 仕様レビュー中 → 仕様レビュー確認・仕様レビュー修正中 → 仕様レビュー修正済み・
 * 実装ステップ作成 → 実装中・実装中 → 実装後レビュー待ち・実装後レビュー中 → 実装後レビュー確認・実装後レビュー修正ステップ作成 → 実装後レビュー修正中・
 * 実装後レビュー修正中 → 実装後レビュー修正済み
 */
const NEXT_STATES: Partial<Record<TaskState, TaskState>> = {
  spec_reviewing: "spec_review_checking",
  spec_review_fixing: "spec_review_fixed",
  impl_step_writing: "implementing",
  implementing: "impl_review_waiting",
  impl_reviewing: "impl_review_checking",
  impl_review_fix_step_writing: "impl_review_fixing",
  impl_review_fixing: "impl_review_fixed",
};

/** AI が作業を終えたときの既定の移り先（人の番・完了・取消は null） */
export const nextStateOf = (state: TaskState): TaskState | null => NEXT_STATES[state] ?? null;

/**
 * 頼むボタンで送る前に移す先（実装待ち → 実装中・実装後レビュー待ちと実装後レビュー修正済み → 実装後レビュー中。新しいチャットでも、いまあるチャットでも、
 * 最初の作業の文脈を移したあとの状態で書くため）
 */
export function startMoveOf(state: TaskState): TaskState | null {
  if (state === "impl_waiting") return "implementing";
  return state === "impl_review_waiting" || state === "impl_review_fixed" ? "impl_reviewing" : null;
}

/** 実装後レビューを頼める状態（実装後レビュー待ち・再レビューの実装後レビュー修正済みと、続ける実装後レビュー中。頼むボタンと送る直前の照らし合わせで同じ） */
export const canAskReview = (state: TaskState): boolean => state === "impl_review_waiting" || state === "impl_reviewing" || state === "impl_review_fixed";

/** 戻す確かめ（propose_task の restore）の戻す先（取消から戻すときだけ押せる確かめで、仕様作成へ戻す） */
export const RESTORE_STATE: TaskState = "spec_writing";

/** 確かめがいまも押せるかを決める、タスクと候補のいまの様子（ないものは null） */
export interface ProposalTarget {
  task: { state: TaskState } | null;
  candidate: { state: CandidateState } | null;
}

/** 確かめがいまも押せるか（出したあとで状態が変わって合わなくなったら押せない = 「済んでいます」） */
export function proposalApplies(payload: ProposalPayload, { task, candidate }: ProposalTarget): boolean {
  switch (payload.kind) {
    case "confirm_steps":
      return task?.state === "spec_writing";
    case "edit_steps":
      // AI はもう出さない（チェックのないステップは AI が直に直す）。前に出したものは、出せた状態（実装待ち・実装中）のあいだだけ押せる
      return task !== null && (task.state === "impl_waiting" || task.state === "implementing");
    case "done":
      // AI が完了の確かめを出すことはもうない（完了は AI も edit_task の state で移す）。前に出した確かめは押せない
      return false;
    case "cancel":
      return task !== null && task.state !== "cancelled";
    case "restore":
      return task?.state === "cancelled";
    case "relink_chat":
      return task !== null;
    case "candidate_done":
    case "candidate_cancel":
      return candidate?.state === "open";
  }
}

/** ステップの進みの表示（5/12。ステップがなければ null） */
export function stepProgress(checked: number, total: number): string | null {
  return total > 0 ? `${checked}/${total}` : null;
}
