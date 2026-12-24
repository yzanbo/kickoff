import type { ChatEvent } from "@shared/chat/chatEvent";

/**
 * チャットの記録を足す以外の形で変えた知らせ（巻き戻しで消した・セッションを付け替えた・チャットを消した）。
 * 記録から作って覚えたもの（コアの索引の覚え。chat/chatIndexCache.ts）を捨てる合図にする。記録を足すだけなら知らせない
 * （記録は後ろに足すだけで、ID は使い回さないので、覚えた分はそのまま使える）
 */
export interface LogRevisions {
  /** そのチャットの記録を書き換えた（event: 中身を書き換えた 1 件だけのとき、その新しい中身。覚えをすべては捨てずに済む） */
  changed(chatId: number, event?: ChatEvent): void;
  /** 書き換えを受け取る（やめる関数を返す） */
  subscribe(listener: (chatId: number, event?: ChatEvent) => void): () => void;
}

export function createLogRevisions(): LogRevisions {
  const listeners = new Set<(chatId: number, event?: ChatEvent) => void>();
  return {
    changed(chatId, event) {
      for (const listener of listeners) listener(chatId, event);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
