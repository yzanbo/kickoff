// 状態ごとのチャットの数え方（画面のサイドバー・ボード・Dock と、コアがメニューバーへ渡す一覧で同じ数にするため shared に置く）
import type { Approval } from "@shared/chat/approvalTypes";
import { agentStateOf, boardColumnOf } from "@shared/chat/state";
import { inStateOrder } from "@shared/chat/stateOrder";
import type { AgentState, Chat } from "@shared/chat/types";

/** 回答待ちの依頼があるチャットの ID（approvals を 1 回なめて作り、チャットごとの判定に使う） */
export type ApprovalIndex = ReadonlySet<number>;

export const approvalIndex = (approvals: readonly Pick<Approval, "chat_id">[]): ApprovalIndex => new Set(approvals.map((a) => a.chat_id));

/** チャットの状態（回答待ちの依頼があれば回答待ち。agentStateOf を、回答待ちの一覧で引く） */
export const chatStateOf = (chat: Chat, approvals: ApprovalIndex): AgentState => agentStateOf(chat, approvals.has(chat.id));

/** 数を出す状態（カンバンの列のうち既読を除いたもの。並びは全体の順 STATE_ORDER: 作業中 → 回答待ち → 未読 → 失敗） */
export const COUNTED_COLUMNS = inStateOrder(["running", "needs_input", "unread", "failed"]);

/** 数を出す状態（作業中・回答待ち・未読・失敗。サイドバーの見出しの数で絞る状態・状態ごとの一覧で並べる状態も同じ） */
export type CountedColumn = (typeof COUNTED_COLUMNS)[number];

/** 状態ごとのチャット数（作業中・回答待ち・未読・失敗） */
export type StateCounts = Record<CountedColumn, number>;

export const EMPTY_STATE_COUNTS = Object.freeze({ running: 0, needs_input: 0, unread: 0, failed: 0 } satisfies StateCounts);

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

/**
 * 隅に数える状態（Dock・メニューバーのアイコンの隅と、画面の角の数の丸。並びは全体の順: 作業中 → 回答待ち → 未読）。
 * 隅は増やさないので失敗の隅はない（数え方は cornerColumnOf）
 */
export const CORNER_COLUMNS = inStateOrder(["running", "needs_input", "unread"]);

export type CornerColumn = (typeof CORNER_COLUMNS)[number];

/** 隅に出す状態ごとのチャット数（作業中・回答待ち・未読） */
export type CornerCounts = Record<CornerColumn, number>;

export const EMPTY_CORNER_COUNTS = Object.freeze({ running: 0, needs_input: 0, unread: 0 } satisfies CornerCounts);

/**
 * 隅に数える状態（null = 隅に出さない）。状態の数（countedColumnOf）とはここだけ違う: まだ読んでいない失敗は「未読」の隅に数え、
 * 読んだあとに残った失敗は隅に出さない（隅は見ていない結果を知らせる所で、残った失敗はサイドバー・ボード・メニューバーのメニューで数える）
 */
export function cornerColumnOf(chat: Chat, pending: ApprovalIndex): CornerColumn | null {
  const column = countedColumnOf(chat, pending);
  if (column === "failed") return chat.unread ? "unread" : null;
  return column;
}

/** 隅に出す状態ごとのチャット数（cornerColumnOf で数える。Dock・メニューバーのアイコン・画面の角の数で同じ数になる） */
export function cornerCounts(chats: readonly Chat[], pending: ApprovalIndex): CornerCounts {
  const counts = { ...EMPTY_CORNER_COUNTS };
  for (const chat of chats) {
    const column = cornerColumnOf(chat, pending);
    if (column) counts[column]++;
  }
  return counts;
}
