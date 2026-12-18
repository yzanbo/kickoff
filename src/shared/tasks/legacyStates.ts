// 古い Kickoff の 9 個の状態（検討中・実行待ち・…）から、いまの 16 個への割り当て。古い控え（.kickoff-task.json）を読むときと、
// 前に AI が呼んだツールの記録を見せるときに使う。DB は移行 v24（tasks の TASKS_SCHEMA_V24）が同じ割り当てで書き換える
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";

/** 古い状態（いまの状態と同じ名前の完了・取消は除く） */
export const LEGACY_TASK_STATES = ["considering", "ready", "running", "review_waiting", "reviewing", "confirming", "review_fixing"] as const;
export type LegacyTaskState = (typeof LEGACY_TASK_STATES)[number];

/** 古い状態 → いまの状態（レビュー待ちは、レビュー指摘を直したあとでなければ実装後レビュー待ち） */
const LEGACY_TO_STATE: Record<LegacyTaskState, TaskState> = {
  considering: "spec_writing",
  ready: "impl_waiting",
  running: "implementing",
  review_waiting: "impl_review_waiting",
  reviewing: "impl_reviewing",
  confirming: "impl_review_checking",
  review_fixing: "impl_review_fixing",
};

const isLegacyState = (value: unknown): value is LegacyTaskState => (LEGACY_TASK_STATES as readonly unknown[]).includes(value);
const isTaskState = (value: unknown): value is TaskState => (TASK_STATES as readonly unknown[]).includes(value);

/**
 * 古い状態をいまの状態へ（いまの状態はそのまま）。afterFix はレビュー指摘を直したあとのレビュー待ち（古い needs_re_review）で、
 * それは実装後レビュー修正済みにする（いまは「直し終えて、再レビューか完了を人が選ぶ」状態があるため）
 */
export function taskStateFromLegacy(state: TaskState | LegacyTaskState, afterFix = false): TaskState {
  if (state === "review_waiting" && afterFix) return "impl_review_fixed";
  return isLegacyState(state) ? LEGACY_TO_STATE[state] : state;
}

/** 状態の値を読む（いまの状態か古い状態。古いレビュー待ちは実装後レビュー待ちとして読む。どちらでもなければ null） */
export function readTaskState(value: unknown): TaskState | null {
  if (isTaskState(value)) return value;
  return isLegacyState(value) ? LEGACY_TO_STATE[value] : null;
}

/** 状態の履歴の 1 行（移す前と後。ほかの項目はそのまま返す） */
interface StateMove<S> {
  from: S;
  to: S;
}

/**
 * 状態の履歴（古い順）をいまの状態へ。レビュー待ちは、そこへ入った行（to ならその行、from なら 1 つ前の行）がレビュー指摘修正中から
 * 来ていれば実装後レビュー修正済みにする（履歴の行は needs_re_review を持たず、直したあとのレビュー待ちへは修正中からしか入らないため）
 */
export function historyFromLegacy<H extends StateMove<TaskState | LegacyTaskState>>(history: readonly H[]): (Omit<H, "from" | "to"> & StateMove<TaskState>)[] {
  return history.map((h, i) => {
    const prev = i > 0 ? history[i - 1] : undefined;
    const enteredFromFix = prev !== undefined && prev.from === "review_fixing" && prev.to === "review_waiting";
    return { ...h, from: taskStateFromLegacy(h.from, enteredFromFix), to: taskStateFromLegacy(h.to, h.from === "review_fixing") };
  });
}
