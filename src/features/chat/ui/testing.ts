// chat の画面のテストの補助: 記録の範囲（索引 ＋ 末尾）を作る・伸ばす・縮める（上の機能のテストが、画面のものが全件と同じかを確かめる）・チャットの一覧を読んだことにする
import { onTestFinished, vi } from "vitest";
import type { Chat } from "@shared/chat/types";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { EMPTY_STATE } from "@/foundation/ui/store/storeTypes";
import { activeChats, archivedChats, NO_CHATS } from "./store/knownChats";

export { startChatStore } from "./store/useChatStore";
export { digestOf, focusLater, prefaceOf, prependTail, rangeFromDetail, shrinkTail, withFocus, type LogRange } from "./store/chatLog";

/** 通信の偽物が、読み取り（GET）に返す空の応答（予約の一覧だけは、配列ではない） */
export const emptyRead = (url: string): Response => Response.json(url.includes("/api/reservations") ? { chat_ids: [], refusals: [] } : []);

/** チャットの一覧（アーカイブしていないもの）を chats で読んだことにする（テストが終わったら空に戻す） */
export async function loadActiveChats(chats: Chat[]): Promise<void> {
  const all = vi.spyOn(chatsApi, "allChats").mockResolvedValue(chats);
  await activeChats.reload();
  all.mockRestore();
  onTestFinished(() => activeChats.update(() => NO_CHATS));
}

/**
 * チャットの一覧（アーカイブしていないもの）を、まだ読めていないことにする（前に流れたテストが読んだままにしていても）。
 * 返す関数に chats を渡すと、その一覧が届いたことにする
 */
export function holdActiveChats(): (chats: Chat[]) => Promise<void> {
  const held = vi.spyOn(activeChats, "get").mockReturnValue(EMPTY_STATE);
  onTestFinished(() => held.mockRestore());
  return async (chats) => {
    await loadActiveChats(chats);
    held.mockRestore();
    activeChats.update((list) => [...list]);
  };
}

/** チャットの一覧を、アーカイブ済み（archived）も読んだことにする（親・子孫・固定をたどる確かめに。テストが終わったら空に戻す） */
export async function loadKnownChats(active: Chat[], archived: Chat[] = []): Promise<void> {
  await loadActiveChats(active);
  const all = vi.spyOn(chatsApi, "allChats").mockResolvedValue(archived);
  await archivedChats.reload();
  all.mockRestore();
  onTestFinished(() => archivedChats.update(() => NO_CHATS));
}
