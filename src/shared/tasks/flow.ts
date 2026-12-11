// タスクの流れの決まり（移り方・確かめがいまも押せるか）。コア・画面・AI のツールで同じものを使う（一覧の並びは @shared/chat/chatTask）
import type { TaskState } from "@shared/chat/chatTask";
import type { CandidateState, ProposalPayload } from "./types";

/** 人が移せる先（検討中 → 実行待ちはステップの確定。完了からは実行中へ、取消からは検討中へ戻す） */
const MOVES: Record<TaskState, readonly TaskState[]> = {
  considering: ["ready", "cancelled"],
  ready: ["running", "cancelled"],
  running: ["done", "cancelled"],
  done: ["running"],
  cancelled: ["considering"],
};

/** 人がその状態へ移せるか */
export const canMove = (from: TaskState, to: TaskState): boolean => MOVES[from].includes(to);

/** AI が聞かずに移せるか（実行待ち → 実行中だけ。ほかは確かめを出し、押すのは人） */
export const aiCanMove = (from: TaskState, to: TaskState): boolean => from === "ready" && to === "running";

/** 戻す先（完了 → 実行中・取消 → 検討中。ほかは戻せないので null） */
export function restoreTarget(state: TaskState): TaskState | null {
  if (state === "done") return "running";
  return state === "cancelled" ? "considering" : null;
}

/** 取消にできる状態か（検討中・実行待ち・実行中） */
export const canCancel = (state: TaskState): boolean => state === "considering" || state === "ready" || state === "running";

/** 確かめがいまも押せるかを決める、タスクと候補のいまの様子（ないものは null） */
export interface ProposalTarget {
  task: { state: TaskState; steps_confirmed_at: string | null } | null;
  candidate: { state: CandidateState } | null;
}

/** 確かめがいまも押せるか（出したあとで状態が変わって合わなくなったら押せない = 「済んでいます」） */
export function proposalApplies(payload: ProposalPayload, { task, candidate }: ProposalTarget): boolean {
  switch (payload.kind) {
    case "confirm_steps":
      return task?.state === "considering";
    case "edit_steps":
      return task !== null && task.steps_confirmed_at !== null && (task.state === "ready" || task.state === "running");
    case "done":
      return task?.state === "running";
    case "cancel":
      return task !== null && canCancel(task.state);
    case "restore":
      return task !== null && restoreTarget(task.state) !== null;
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
