// チャットごとの書きかけの持ち主（拡張点 chatDrafts）と、消えたチャットの書きかけの片付け。
// 書きかけは入力欄・送信待ち・会話の欄などの上の機能が別々に残すので、それぞれが登録し、消す時機はここで 1 つにそろえる
import { useEffect, useSyncExternalStore } from "react";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { findGoneChats } from "@shared/chat/goneChats";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { definePoint } from "@/foundation/ui/points";
import type { AppHost } from "@/foundation/ui/shell/points";
import { storedIds, subscribeFamily, type SettingFamily } from "@/foundation/ui/storage";
import { chatsApi } from "./api/chats";

export interface ChatDraftOwner {
  id: string;
  /** 書きかけを残す設定（ID は「チャット」か「チャット:…」） */
  families: readonly SettingFamily<unknown>[];
  /** そのチャットの書きかけを消す（なければ何もしない） */
  forget(chatId: number): void;
}

export const chatDrafts = definePoint<ChatDraftOwner>("chatDrafts", { key: (o) => o.id });

/** 書きかけの残っているチャット（番号の小さい順） */
function draftedChatIds(): number[] {
  const ids = chatDrafts.items().flatMap((o) => o.families.flatMap((f) => storedIds(f).map((id) => Number.parseInt(id, 10))));
  return [...new Set(ids)].filter((id) => id > 0).sort((a, b) => a - b);
}

function forgetChatDrafts(chatId: number): void {
  for (const owner of chatDrafts.items()) owner.forget(chatId);
}

/**
 * もうないチャットの書きかけを消す（切れていた間に消えたチャットは、知らせ chat_deleted が届かないため）
 */
export async function forgetGoneChatDrafts(): Promise<void> {
  const gone = await findGoneChats(draftedChatIds(), (archived) => chatsApi.allChats({ archived }));
  gone.forEach(forgetChatDrafts);
}

function useChatDraftCleanup() {
  useEffect(() => {
    // 書きかけに付いて生きるもの（要約の案など）はウィンドウごとにあるので、知らせはどのウィンドウでも受ける
    const offDeleted = onServerEvent("chat_deleted", (e) => forgetChatDrafts(e.id));
    // 一覧を読めなければ消さない（次につながったときにまた確かめる）
    const offOpen = isPopoutWindow() ? undefined : onServerOpen(() => void forgetGoneChatDrafts().catch(() => {}));
    return () => {
      offDeleted();
      offOpen?.();
    };
  }, []);
}

export const chatDraftCleanupHost: AppHost = { id: "chat.draftCleanup", windows: "both", useEffect: useChatDraftCleanup };

function subscribeDrafts(listener: () => void): () => void {
  const offs = chatDrafts.items().flatMap((o) => o.families.map((f) => subscribeFamily(f, listener)));
  return () => offs.forEach((off) => off());
}

/** 書きかけの残っているチャット（書いた・消したら描き直す） */
export function useDraftedChatIds(): ReadonlySet<number> {
  const key = useSyncExternalStore(subscribeDrafts, () => draftedChatIds().join(","));
  return new Set(key === "" ? [] : key.split(",").map(Number));
}
