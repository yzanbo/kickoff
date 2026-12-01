// 状態ごとのチャットの数え方（画面のサイドバー・ボード・Dock と、コアがメニューバーへ渡す一覧で同じ数にするため shared に置く）
import type { Approval } from "@shared/chat/approvalTypes";
import { agentStateOf, boardColumnOf } from "@shared/chat/state";
import type { AgentState, Chat } from "@shared/chat/types";

/** 回答待ちの依頼があるチャットの ID（approvals を 1 回なめて作り、チャットごとの判定に使う） */
export type ApprovalIndex = ReadonlySet<number>;

export const approvalIndex = (approvals: readonly Pick<Approval, "chat_id">[]): ApprovalIndex => new Set(approvals.map((a) => a.chat_id));

/** チャットの状態（回答待ちの依頼があれば回答待ち。agentStateOf を、回答待ちの一覧で引く） */
export const chatStateOf = (chat: Chat, approvals: ApprovalIndex): AgentState => agentStateOf(chat, approvals.has(chat.id));

/** 数を出す状態（カンバンの列のうち既読を除いたもの。この順に並べる） */
export const COUNTED_COLUMNS = ["running", "needs_input", "unread"] as const;

/** 数を出す状態（作業中・回答待ち・未読。サイドバーの見出しの数で絞る状態・⌘⇧A のまとまりも同じ） */
export type CountedColumn = (typeof COUNTED_COLUMNS)[number];

/** 状態ごとのチャット数（作業中・回答待ち・未読） */
export type StateCounts = Record<CountedColumn, number>;

export const EMPTY_STATE_COUNTS = Object.freeze({ running: 0, needs_input: 0, unread: 0 } satisfies StateCounts);

/** 数える状態（カンバンの列と同じ決め方 boardColumnOf。既読とアーカイブ済みは null = 数えない） */
export function countedColumnOf(chat: Chat, pending: ApprovalIndex): CountedColumn | null {
  if (chat.archived_at) return null;
  const column = boardColumnOf(chatStateOf(chat, pending));
  return column === "read" ? null : column;
}

/**
 * 状態ごとのチャット数（countedColumnOf で数える）。
 * サイドバーのプロジェクト・プロジェクトの画面の見出し・全プロジェクトの画面の見出し・Dock・メニューバーで同じ数になるよう、決め方は countedColumnOf だけ
 */
export function stateCounts(chats: readonly Chat[], pending: ApprovalIndex): StateCounts {
  const counts = { ...EMPTY_STATE_COUNTS };
  for (const chat of chats) {
    const column = countedColumnOf(chat, pending);
    if (column) counts[column]++;
  }
  return counts;
}
