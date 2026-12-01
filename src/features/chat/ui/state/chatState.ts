import { needsAttention } from "@shared/chat/state";
import { chatStateOf, type ApprovalIndex } from "@shared/chat/stateCounts";
import { summarizeStates } from "@shared/chat/stateLooks";
import type { AgentState, Chat } from "@shared/chat/types";

/** いくつかの状態をまとめた 1 つの印（StatusSlot に渡す。unread は作業中のリングの右上の緑の点） */
export interface SummaryState {
  state: AgentState;
  unread: boolean;
}

/**
 * いくつかの状態を 1 つの印にまとめる（入力欄の上の子チャット・サブエージェントのピルの左。開かなくても様子が分かるように）。
 * 強い順（STATE_STRENGTH: 回答待ち > 作業中 > 失敗 > 未読 > 既読）でいちばん強いものを出し、作業中で、ほかに未読があれば unread（リングに緑の点を重ねる）。空なら既読
 */
export function summaryState(states: readonly AgentState[]): SummaryState {
  const { mark, counts } = summarizeStates(states);
  const state = mark ?? "read";
  return { state, unread: state === "running" && counts.unread > 0 };
}

/** 要対応のチャット（アーカイブしたものは除く。元の順のまま）。pending は回答待ちの一覧 */
export const waitingChats = <T extends Chat>(chats: readonly T[], pending: ApprovalIndex): T[] => chats.filter((r) => !r.archived_at && needsAttention(chatStateOf(r, pending)));
