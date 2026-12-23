// chat の画面のテストの補助: 記録の範囲（索引 ＋ 末尾）を作る・伸ばす・縮める（上の機能のテストが、画面のものが全件と同じかを確かめる）・チャットの一覧を読んだことにする
import { onTestFinished, vi } from "vitest";
import type { Chat } from "@shared/chat/types";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { activeChats, archivedChats, NO_CHATS } from "./store/knownChats";

export { digestOf, focusLater, prefaceOf, prependTail, rangeFromDetail, shrinkTail, withFocus, type LogRange } from "./store/chatLog";

/** チャットの一覧（アーカイブしていないもの）を chats で読んだことにする（テストが終わったら空に戻す） */
export async function loadActiveChats(chats: Chat[]): Promise<void> {
  const all = vi.spyOn(chatsApi, "allChats").mockResolvedValue(chats);
  await activeChats.reload();
  all.mockRestore();
  onTestFinished(() => activeChats.update(() => NO_CHATS));
}

/** チャットの一覧を、アーカイブ済み（archived）も読んだことにする（親・子孫・固定をたどる確かめに。テストが終わったら空に戻す） */
export async function loadKnownChats(active: Chat[], archived: Chat[] = []): Promise<void> {
  await loadActiveChats(active);
  const all = vi.spyOn(chatsApi, "allChats").mockResolvedValue(archived);
  await archivedChats.reload();
  all.mockRestore();
  onTestFinished(() => archivedChats.update(() => NO_CHATS));
}
