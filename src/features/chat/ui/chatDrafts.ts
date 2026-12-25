// チャットごとの書きかけの持ち主（拡張点 chatDrafts）と、消えたチャットの書きかけの片付け。
// 書きかけは入力欄・送信待ち・会話の欄などの上の機能が別々に残すので、それぞれが登録し、消す時機はここで 1 つにそろえる
import { useSyncExternalStore } from "react";
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { findGoneChats } from "@shared/chat/goneChats";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { definePoint } from "@/foundation/ui/points";
import type { AppHost } from "@/foundation/ui/shell/points";
import { storedIds, subscribeFamily, type SettingFamily } from "@/foundation/ui/storage";
import { chatsApi } from "./api/chats";
import { chatQueueApi } from "./api/queue";

export interface ChatDraftOwner {
  id: string;
  /** 書きかけを残す設定（ID は「チャット」か「チャット:…」） */
  families: readonly SettingFamily<unknown>[];
  /** そのチャットの書きかけを消す（なければ何もしない） */
  forget(chatId: number): void;
  /** false なら、残っていても「書きかけのあるチャット」（useDraftedChatIds）に数えない（省けば数える） */
  marks?: boolean;
}

export const chatDrafts = definePoint<ChatDraftOwner>("chatDrafts", { key: (o) => o.id });

/** 書きかけの残っているチャット（番号の小さい順） */
function draftedChatIds(owners: readonly ChatDraftOwner[] = chatDrafts.items()): number[] {
  const ids = owners.flatMap((o) => o.families.flatMap((f) => storedIds(f).map((id) => Number.parseInt(id, 10))));
  return [...new Set(ids)].filter((id) => id > 0).sort((a, b) => a - b);
}

/** そのチャットの書きかけを消す（消えたチャット・書きかけをほかへ移し終えたチャット） */
export function forgetChatDrafts(chatId: number): void {
  for (const owner of chatDrafts.items()) owner.forget(chatId);
}

/** 取りやめて消えた新しいチャットのうち、まだどのウィンドウも戻す内容を受け取っていないもの */
const unreturnedChats = async (): Promise<number[]> => (await chatQueueApi("GET /api/returned-drafts")).flatMap((d) => d.body.new_chat?.from_chat_id ?? []);

/**
 * もうないチャットの書きかけを消す（切れていた間に消えたチャットは、知らせ chat_deleted が届かないため）。
 * まだ戻す内容を受け取っていないチャットの分は残す（受け取ったウィンドウが、書きかけも移してから消す）。
 * 戻す内容は、一覧のあとに読む（先に読むと、間に消えたチャットの分を見落とす）
 */
export async function forgetGoneChatDrafts(unreturned: () => Promise<readonly number[]> = unreturnedChats): Promise<void> {
  const gone = await findGoneChats(draftedChatIds(), (archived) => chatsApi.allChats({ archived }));
  if (gone.length === 0) return;
  const left = new Set(await unreturned());
  gone.filter((id) => !left.has(id)).forEach(forgetChatDrafts);
}

/** 消えたチャットの書きかけを片付け始める（sweeps = つながったときに、もうないチャットの分も消す）。やめるときは返り値を呼ぶ */
export function startChatDraftCleanup({ sweeps }: { sweeps: boolean }): () => void {
  /** 戻す内容が届いたチャット（続けて届く chat_deleted では消さない。受け取るウィンドウがまだ開いていないことがある） */
  const returning = new Set<number>();
  const offs = [
    onServerEvent("returned_draft", ({ draft }) => void (draft.body.new_chat && returning.add(draft.body.new_chat.from_chat_id))),
    // 書きかけに付いて生きるもの（要約の案など）はウィンドウごとにあるので、知らせはどのウィンドウでも受ける
    onServerEvent("chat_deleted", (e) => void (returning.delete(e.id) || forgetChatDrafts(e.id))),
    // 一覧を読めなければ消さない（次につながったときにまた確かめる）
    ...(sweeps ? [onServerOpen(() => void forgetGoneChatDrafts().catch(() => {}))] : []),
  ];
  return () => offs.forEach((off) => off());
}

export const chatDraftCleanupHost: AppHost = { id: "chat.draftCleanup", windows: "both", start: () => startChatDraftCleanup({ sweeps: !isPopoutWindow() }) };

const markingOwners = () => chatDrafts.items().filter((o) => o.marks !== false);

function subscribeDrafts(listener: () => void): () => void {
  const offs = markingOwners().flatMap((o) => o.families.map((f) => subscribeFamily(f, listener)));
  return () => offs.forEach((off) => off());
}

/** 書きかけの残っているチャット（書いた・消したら描き直す） */
export function useDraftedChatIds(): ReadonlySet<number> {
  const key = useSyncExternalStore(subscribeDrafts, () => draftedChatIds(markingOwners()).join(","));
  return new Set(key === "" ? [] : key.split(",").map(Number));
}
