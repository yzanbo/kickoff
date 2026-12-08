// 見出しの右クリックの「◯ 件を既読にする」で変えるチャットの決め方（サイドバーのまとまり・プロジェクトの見出し・ボードの見出しで共通）
import { failureRemains } from "@shared/chat/state";
import type { AgentState, Chat } from "@shared/chat/types";
import { walkDown } from "@shared/foundation/tree";

/** まとめて既読にする中身（targets = 未読の印を消すチャット・failuresLeft = 消さずに残る失敗の数） */
export interface BulkSeenPlan {
  targets: Chat[];
  failuresLeft: number;
}

/**
 * まとまりのチャット roots と、その子孫（子・孫…）から、まとめて既読にするものを決める。
 * - 未読の印があるものだけを変える。作業中・回答待ちは変えない（未読・既読は作業が終わってからだけの状態。手で既読にするのと同じ readToggleOf の決まり）
 * - 失敗は消さない（中を見ずに押す操作なので、手当てまで残す）。残る失敗の数を数えて、メニューに添える
 * - アーカイブ済みの子孫は、親もアーカイブ済みのときだけ入れる（descendantStates と同じ。サイドバーの閉じた見出しの数と合わせる）。
 *   withArchived なら親に関係なく入れる（プロジェクトの見出し = アーカイブ済みも含めて全部）
 * 同じチャットが roots に何度出ても（要対応などで子が親と同じまとまりに並ぶとき）1 回だけ数える。親を巡る壊れたデータでも止まる
 */
export function planBulkSeen(
  roots: readonly Chat[],
  childrenOf: (id: number) => readonly Chat[] | undefined,
  stateOf: (chat: Chat) => AgentState,
  { withArchived = false }: { withArchived?: boolean } = {},
): BulkSeenPlan {
  const members = new Map<number, Chat>();
  for (const root of roots) {
    if (members.has(root.id)) continue;
    members.set(root.id, root);
    const archivedToo = withArchived || root.archived_at !== null;
    walkDown(
      childrenOf(root.id) ?? [],
      (c) => childrenOf(c.id) ?? [],
      (c) => {
        if (c.archived_at && !archivedToo) return false;
        members.set(c.id, c);
      },
      { key: (c) => c.id, seen: [root.id] },
    );
  }
  const targets: Chat[] = [];
  let failuresLeft = 0;
  for (const chat of members.values()) {
    const state = stateOf(chat);
    if (failureRemains(chat)) failuresLeft++;
    if (chat.unread && state !== "running" && state !== "needs_input") targets.push(chat);
  }
  return { targets, failuresLeft };
}

/** 項目の名前（件数は実際に変わる数） */
export const bulkSeenLabel = (plan: BulkSeenPlan): string => `${plan.targets.length} 件を既読にする`;

/** 項目の右に添える、残る失敗の知らせ（残るものがなければ null） */
export const bulkSeenNote = (plan: BulkSeenPlan): string | null => (plan.failuresLeft > 0 ? `失敗 ${plan.failuresLeft} 件は残ります` : null);
