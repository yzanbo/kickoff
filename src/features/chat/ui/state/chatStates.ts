import type { Approval } from "@shared/chat/approvalTypes";
import type { AgentState, Chat } from "@shared/chat/types";
import { memoLast } from "@/features/chat/ui/store/chatSelector";
import { useApprovals } from "@/features/chat/ui/store/approvals";
import { approvalIndex, chatStateOf, type ApprovalIndex } from "@shared/chat/stateCounts";

/** 回答待ちの依頼の一覧から 1 回だけ作る、チャットの状態の引き当て（回答待ちの店の一覧が変わるたびに作り直す） */
export interface ChatStates {
  /** すべてのプロジェクトの、回答待ちの依頼 */
  approvals: Approval[];
  /** 回答待ちの依頼があるチャットの ID */
  pending: ApprovalIndex;
  /** チャットの状態（回答待ちの依頼があれば回答待ち。chatStateOf と同じ） */
  stateOf: (chat: Chat) => AgentState;
  /** そのチャットの回答待ちの依頼の数（カードの「回答 n件」） */
  pendingCount: (chatId: number) => number;
}

export function indexApprovals(approvals: Approval[]): ChatStates {
  const pending = approvalIndex(approvals);
  const counts = new Map<number, number>();
  for (const a of approvals) counts.set(a.chat_id, (counts.get(a.chat_id) ?? 0) + 1);
  return { approvals, pending, stateOf: (chat) => chatStateOf(chat, pending), pendingCount: (chatId) => counts.get(chatId) ?? 0 };
}

const statesOf = memoLast(indexApprovals);

/** チャットの状態・回答待ちの数（回答待ちの店から。同じ一覧なら同じ値） */
export const useChatStates = (): ChatStates => statesOf(useApprovals());
