// タスクの流れの決まり（人がメニュー・ドラッグで入れる状態・AI が作業を終えたときの移り先・確かめがいまも押せるか）。
// コア・画面・AI のツールで同じものを使う（一覧の並び・大グループ・誰の番は @shared/chat/chatTask）
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { CandidateState, ProposalPayload, TaskMoveVia } from "./types";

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

/**
 * 実行のリストの確定が効いているか（効いていれば、AI は足すだけで、消す・書き換えるは人が押す確かめ）。仕様作成のあいだは効かない:
 * 仕様作成へ戻しても確定の記録は消さず（すぐ戻せば元どおりになるように）、戻しただけで AI が下書きを直せなくならないようにするため
 */
export const stepsConfirmed = (task: { state: TaskState; steps_confirmed_at: string | null }): boolean => task.steps_confirmed_at !== null && task.state !== "spec_writing";

/** 戻す確かめ（propose_task の restore）の戻す先（取消から戻すときだけ押せる確かめで、仕様作成へ戻す） */
export const RESTORE_STATE: TaskState = "spec_writing";

/** 確かめがいまも押せるかを決める、タスクと候補のいまの様子（ないものは null） */
export interface ProposalTarget {
  task: { state: TaskState; steps_confirmed_at: string | null } | null;
  candidate: { state: CandidateState } | null;
}

/** 確かめがいまも押せるか（出したあとで状態が変わって合わなくなったら押せない = 「済んでいます」） */
export function proposalApplies(payload: ProposalPayload, { task, candidate }: ProposalTarget): boolean {
  switch (payload.kind) {
    case "confirm_steps":
      return task?.state === "spec_writing";
    case "edit_steps":
      return task !== null && stepsConfirmed(task) && (task.state === "impl_waiting" || task.state === "implementing");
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
