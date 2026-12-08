// カンバンとステータス表示の決め方（コア・画面の両方で使う。Node 依存を持ち込まないこと）
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { AgentState, BoardColumn, Chat } from "@shared/chat/types";

/**
 * 失敗が残っているか: 最後の作業が失敗で終わり（status = failed）、自動の再開を待っておらず、まだ確認していない（failure_handling が null）。
 * 読んだ（unread を消した）だけでは消えず、次の作業が始まる・「既読にする」・アーカイブで手当てする
 */
export const failureRemains = (chat: Pick<Chat, "status" | "failure_handling">): boolean => chat.status === "failed" && chat.failure_handling === null;

/**
 * チャットのエージェントの状態。優先順位:
 * 回答待ち → 失敗 → 作業中 → 未読 → 既読。
 * 失敗は読んだあとも手当てするまで残す（failureRemains）。自動の再開を待つ失敗・確認した失敗は、ふつうの未読 → 既読。
 * コア・画面・スマホ・メニューバーがこの関数で決める
 */
export function agentStateOf(chat: Chat, hasPendingApproval: boolean): AgentState {
  if (hasPendingApproval) return "needs_input";
  if (failureRemains(chat)) return "failed";
  if (chat.status === "running") return "running";
  if (chat.unread) return "unread";
  return "read";
}

/**
 * 未読にする「新しい結果」の記録か: AI の文章の返答（サブエージェントのものは除く）・作業の終わり・失敗。
 * ツールの実行・考え中などの途中経過では未読にしない（作業中のチャットがずっと未読になるのを防ぐ）。
 * コア（turn.ts が未読を付ける）と画面（useMarkSeen が既読にする）が同じこの関数を使う。既読にしてよいかを見る db/events.ts の
 * latestUnreadId は同じ条件を SQL で書いているので、変えたらそちらも直す
 */
export function isUnreadEvent(event: ChatEvent): boolean {
  if (event.type === "text") return !event.data.parent;
  return event.type === "result" || event.type === "error";
}

/** 作業中のまま、まだ見ていない返答がある（作業中の印に未読の点を重ねる。カンバンの列・未読の数は作業中のまま） */
export function busyWithUnread(chat: Chat, state: AgentState): boolean {
  return chat.unread && state === "running";
}

/** いくつかの状態をまとめるときの強い順（回答待ちは手を止めているので最優先、次に作業中のリング。ボードの列の並びとは別） */
export const STATE_STRENGTH = ["needs_input", "running", "failed", "unread", "read"] as const satisfies readonly AgentState[];

/** カンバンの列（AI の状態だけで決まる。失敗は手当てするまで失敗の列で、未読の列には入れない） */
export function boardColumnOf(state: AgentState): BoardColumn {
  switch (state) {
    case "running":
    case "needs_input":
    case "unread":
    case "failed":
      return state;
    case "read":
      return "read";
  }
}

/** 自分が見る番か（要対応。カンバンの回答待ち・未読・失敗の列と同じ。失敗は読んだあとも手当てするまで入る）。サイドバーの要対応・⌘⇧A のボタンの数で共通 */
export const needsAttention = (state: AgentState): boolean => {
  const column = boardColumnOf(state);
  return column === "needs_input" || column === "unread" || column === "failed";
};

/**
 * 行の名前を太字にするか: 回答待ちと、まだ読んでいない結果があるとき（unread = chat.unread。未読・作業中のまま読んでいない返答・まだ読んでいない失敗）。
 * 太字は「まだ見ていない」の意味だけに保つので、読んだあとに残った失敗は太字にせず、失敗の印だけを残す
 */
export const showsBold = (state: AgentState, unread: boolean): boolean => state === "needs_input" || unread;
