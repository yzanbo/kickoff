// タスクの流れの決まり（移り方・確かめがいまも押せるか）。コア・画面・AI のツールで同じものを使う（一覧の並びは @shared/chat/chatTask）
import type { TaskState } from "@shared/chat/chatTask";
import type { CandidateState, ProposalPayload } from "./types";

/**
 * 人が移せる先。進める: 検討中 → 実行待ち（ステップの確定）→ 実装中 → レビュー待ち →（レビューを頼む）レビュー中 → 確認待ち → 完了（初回の軽いものはレビュー待ちから完了）。
 * 確認待ちから指摘を選んでレビュー指摘修正中 → 修正後はレビュー待ちへ戻して再レビュー。
 * 戻す: レビュー待ち・確認待ち・完了 → 検討中（直す）、完了 → 確認待ち（もう一度見る）、取消 → 検討中。完了・取消のほかはどれからも取消へ
 */
const MOVES: Record<TaskState, readonly TaskState[]> = {
  considering: ["ready", "cancelled"],
  ready: ["running", "cancelled"],
  running: ["review_waiting", "cancelled"],
  review_waiting: ["reviewing", "done", "considering", "cancelled"],
  reviewing: ["confirming", "cancelled"],
  confirming: ["review_fixing", "done", "considering", "cancelled"],
  review_fixing: ["review_waiting", "cancelled"],
  done: ["confirming", "considering"],
  cancelled: ["considering"],
};

/** 人がその状態へ移せるか */
export const canMove = (from: TaskState, to: TaskState): boolean => MOVES[from].includes(to);

/**
 * AI が聞かずに移せる先（「from>to」）。始める（実行待ち → 実装中・レビュー待ち → レビュー中）・終えた（実装中 → レビュー待ち・レビュー中 → 確認待ち・レビュー指摘修正中 → レビュー待ち）と、
 * チャットで頼まれたときの戻し（レビュー待ち・確認待ち・完了 → 検討中・完了 → 確認待ち）。実行待ちにする・レビュー指摘修正を始める・完了・取消・取消から戻すのは人だけ
 */
const AI_MOVES: ReadonlySet<string> = new Set([
  "ready>running",
  "review_waiting>reviewing",
  "running>review_waiting",
  "reviewing>confirming",
  "review_fixing>review_waiting",
  "review_waiting>considering",
  "confirming>considering",
  "done>considering",
  "done>confirming",
]);

/** レビュー指摘修正中へ直接移そうとしたときの理由（未対応の指摘を選んでから始める） */
export const REVIEW_FIX_NEED_FINDINGS = "レビュー指摘欄で未対応の指摘を選んで「レビュー指摘を直す」から始めてください";

/** 完了にできない理由（完了にできるなら null。コアの状態変更・画面のメニュー・一覧のドラッグで同じ条件を使う） */
export function doneBlockReason(task: { state: TaskState; needs_re_review: boolean; open_findings_count: number }): string | null {
  if (task.state === "review_waiting" && task.needs_re_review) {
    return "レビュー指摘の修正後は、再レビューを済ませてから完了にしてください";
  }
  if (task.open_findings_count > 0) {
    return `未対応のレビュー指摘が ${task.open_findings_count} 件あります。修正するか、理由を添えて見送ってから完了にしてください`;
  }
  return null;
}

/** AI が聞かずに移せるか */
export const aiCanMove = (from: TaskState, to: TaskState): boolean => AI_MOVES.has(`${from}>${to}`);

/**
 * 検討中へ戻すと、ステップの新しい回を作るか（レビュー待ち・確認待ち・完了からの直し。新しい回の実行のリストは空から書き直す）。
 * 取消から戻すときは作らない（やめた作業の続きで、いまの回を確定前に戻すだけ）
 */
export const opensNewRound = (from: TaskState, to: TaskState): boolean => to === "considering" && from !== "cancelled" && canMove(from, to);

/** 頼むボタンで送る前に移す先（実行待ち → 実行中・レビュー待ち → レビュー中。新しいチャットでも、いまあるチャットでも、最初の作業の文脈を移したあとの状態で書くため） */
export function startMoveOf(state: TaskState): TaskState | null {
  if (state === "ready") return "running";
  return state === "review_waiting" ? "reviewing" : null;
}

/** 戻す確かめ（propose_task の restore）の戻す先（取消 → 検討中だけ。完了からは AI が聞かずに戻せるので確かめは要らない） */
export const restoreTarget = (state: TaskState): TaskState | null => (state === "cancelled" ? "considering" : null);

/** 取消にできる状態か（完了・取消のほか） */
export const canCancel = (state: TaskState): boolean => canMove(state, "cancelled");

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
      // AI が完了の確かめを出すことはもうない（完了にするのは人だけ）。前に出した確かめは押せない
      return false;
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
