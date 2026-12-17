// 知っているチャット（knownChat）を部品から引く hook。1 件の useKnownChat と、ID の並びの useKnownChats。どちらも引いたチャットが変わったときだけ描き直す
import { useEffect, useSyncExternalStore } from "react";
import type { Chat } from "@shared/chat/types";
import { useStoreStatus } from "@/foundation/ui/store/useStore";
import { activeChats, fetchChatRow, knownChat, NO_CHATS, sameItems, subscribeKnown } from "./knownChats";

/**
 * ID のチャット（knownChat を部品から。右の欄の子チャットのタブの状態の印）。
 * fetch: 一覧が届いても知らないチャットなら、行を 1 回取って一覧の外で見たチャットに入れる（タブが指すチャット。詳細の覚えから外れたアーカイブ済みなど）
 */
export function useKnownChat(id: number, { fetch = false }: { fetch?: boolean } = {}): Chat | undefined {
  const { loaded } = useStoreStatus(activeChats);
  const chat = useSyncExternalStore(subscribeKnown, () => knownChat(id));
  const missing = fetch && loaded && id > 0 && !chat;
  useEffect(() => (missing ? fetchChatRow(id) : undefined), [missing, id]);
  return chat;
}

/** ID の並びのチャット（並びの順。lookup で引けないものは入れない）。prev と同じチャットが同じ順に並ぶなら prev のまま（使う部品を描き直さない） */
export function chatsOfIds(ids: readonly number[], lookup: (id: number) => Chat | undefined, prev: readonly Chat[] | undefined): readonly Chat[] {
  const next = ids.flatMap((id) => lookup(id) ?? []);
  if (prev && sameItems(prev, next)) return prev;
  return next.length > 0 ? next : NO_CHATS;
}

// ID の並び（"3,10"）ごとの直前の結果。その並びを読む部品がなくなったら捨てる（ほかの部品も同じ並びを読んでいれば、次に読むときに作り直すだけ）
const lastLists = new Map<string, readonly Chat[]>();

function knownChatsOf(key: string): readonly Chat[] {
  const next = chatsOfIds(key === "" ? [] : key.split(",").map(Number), knownChat, lastLists.get(key));
  lastLists.set(key, next);
  return next;
}

/**
 * ID の並びのチャット（useKnownChat の並び版。並びの順で、知らないものは入れない。いま見えているチャットのタスクを引くときなど）。
 * fetch: 一覧が届いても知らないチャットは、行を 1 回取る（別ウィンドウでは、一覧にないアーカイブ済みのチャットの詳細を読んでいないため）
 */
export function useKnownChats(ids: readonly number[], { fetch = false }: { fetch?: boolean } = {}): readonly Chat[] {
  const { loaded } = useStoreStatus(activeChats);
  const key = ids.join(",");
  const chats = useSyncExternalStore(subscribeKnown, () => knownChatsOf(key));
  useEffect(() => () => void lastLists.delete(key), [key]);
  const missing = fetch && loaded ? ids.filter((id) => id > 0 && !chats.some((c) => c.id === id)).join(",") : "";
  useEffect(() => {
    if (missing === "") return undefined;
    const stops = missing.split(",").map((id) => fetchChatRow(Number(id)));
    return () => stops.forEach((stop) => stop());
  }, [missing]);
  return chats;
}
