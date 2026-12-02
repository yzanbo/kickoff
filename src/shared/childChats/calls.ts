// 子孫のチャットからの呼びかけ（回答待ち・承認待ち）を集める（純粋）。親チャットの入力欄の上の知らせが読む（パソコンの画面とスマホで同じ決まり）
import type { Chat } from "@shared/chat/types";

/** 呼びかけ 1 つ: 待っているチャット・その依頼・親チャットから見た道筋（間の子チャットの名前。直接の子なら空） */
export interface ChildCall<A> {
  chat: Chat;
  approval: A;
  path: string[];
}

/** たどる深さの上限（輪になっていても止まるように。孫・ひ孫までで足りる） */
const MAX_DEPTH = 8;

/**
 * rootId のチャットの子孫（アーカイブしていないもの）のうち、回答待ちの依頼を出しているものを、依頼の届いた順に並べる。
 * 同じチャットが依頼をいくつも出していれば、最初の 1 つだけ（答えると次が出る）
 */
export function childCallsOf<A extends { chat_id: number; created_at: string }>(rootId: number, childrenOf: (id: number) => readonly Chat[] | undefined, approvals: readonly A[]): ChildCall<A>[] {
  if (approvals.length === 0) return [];
  const first = new Map<number, A>();
  for (const a of approvals) if (!first.has(a.chat_id)) first.set(a.chat_id, a);
  const calls: ChildCall<A>[] = [];
  const seen = new Set<number>([rootId]);
  const walk = (id: number, path: string[], depth: number) => {
    for (const chat of childrenOf(id) ?? []) {
      if (seen.has(chat.id) || chat.archived_at) continue;
      seen.add(chat.id);
      const approval = first.get(chat.id);
      if (approval) calls.push({ chat, approval, path });
      if (depth < MAX_DEPTH) walk(chat.id, [...path, chat.title], depth + 1);
    }
  };
  walk(rootId, [], 1);
  return calls.sort((a, b) => a.approval.created_at.localeCompare(b.approval.created_at));
}
