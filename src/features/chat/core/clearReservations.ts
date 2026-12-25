// チャットをしまう・消す・移す前に、作業場所を移す予約を取りやめる（待つ処理。トランザクションに入る前に、画面からの操作の入口で済ませる）。
// 取りやめたあとに残っていれば、しまう・消す・移す処理が requireNoWork で断るので、入口を足し忘れても、作りかけのワークツリーを置き去りにしない
import type { Chat } from "@shared/chat/types";
import { Conflict } from "@/foundation/core/errors";
import type { ChatStoreDeps } from "./stores";
import type { ChatRunPort } from "./run/runnerTypes";

export interface ClearReservationDeps {
  store: Pick<ChatStoreDeps, "chats">;
  runner: Pick<ChatRunPort, "reservationOf" | "cancelReservations" | "requireIdle" | "occupiedBy">;
}

const familyOf = (store: ClearReservationDeps["store"], chatId: number): Chat[] => {
  const chat = store.chats.get(chatId);
  return chat ? [chat, ...store.chats.descendants(chatId)] : [];
};

/**
 * 家系の予約を取りやめ、片付けが済むのを待つ（取りやめられなければ 409）。どれかが作業中・用意中なら、どの予約もやめずに 409（しまえないのに予約だけが消えないように。action は「アーカイブ」などの、行う操作の名前）。
 * openOnly = 見るのは、まだしまっていないものだけ（アーカイブは、もうしまったものに触らない）。
 * 取りやめたあとのチャットを返す。始める前だった空の新しいチャットは、取りやめるとゴミ箱へ入るので null
 */
export async function clearFamilyReservations({ store, runner }: ClearReservationDeps, chat: Chat, action: string, { openOnly = false }: { openOnly?: boolean } = {}): Promise<Chat | null> {
  const family = familyOf(store, chat.id).filter((c) => !openOnly || c.archived_at === null);
  const held = family.filter((c) => runner.reservationOf(c.id) !== null).map((c) => c.id);
  if (held.length === 0) return chat;
  for (const c of family) runner.requireIdle(c.id, action);
  await runner.cancelReservations(held);
  return store.chats.get(chat.id) ?? null;
}

/** 始める前だったチャットが、予約をやめてゴミ箱へ入ったので、頼まれた操作をしなかった（action は「アーカイブ」など） */
export const discardedInstead = (action: string): Conflict => new Conflict(`まだ始まっていないチャットだったので、${action}せずにゴミ箱へ入れました。送る前の文は、始めた画面に戻しています`);

/**
 * ノート（フォルダなら中のノートも）のチャットの家系の予約を取りやめる。作業中・用意中のものがある家系には触らない（ノートをゴミ箱へ入れても、そのチャットは残すため）
 */
export async function clearNoteReservations({ store, runner }: ClearReservationDeps, projectId: number, notePath: string): Promise<void> {
  const held = store.chats.noteChats(projectId, notePath).flatMap((chat) => {
    const ids = familyOf(store, chat.id).map((c) => c.id);
    return ids.some((id) => runner.occupiedBy(id) !== null) ? [] : ids.filter((id) => runner.reservationOf(id) !== null);
  });
  if (held.length > 0) await runner.cancelReservations(held);
}
