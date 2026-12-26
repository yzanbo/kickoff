// 利用者がチャットを消す手順（チャットの削除と、使用容量の画面の両方から）: 作業場所を移す予約を取りやめる → 子チャットも一緒にゴミ箱へ
import type { Chat } from "@shared/chat/types";
import { clearFamilyReservations, type ClearReservationDeps } from "@/features/chat/core/clearReservations";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { NotFound } from "@/foundation/core/errors";
import { trashChat, type ChatTrashDeps } from "./chatTrash";

export interface RemoveFamilyDeps extends ChatTrashDeps {
  store: ChatTrashDeps["store"] & Pick<ChatStoreDeps, "returnedDrafts">;
  runner: Omit<ChatTrashDeps["runner"], "reservationOf"> & ClearReservationDeps["runner"];
}

export interface RemovedFamily {
  trashId: string;
  /** 予約を取りやめても片付けられずに残した変更・ワークツリーを伝える文（会話に書いてあるので、完全に消すと場所が分からなくなる） */
  leftovers: string[];
}

/** 作業中のものがあれば 409。cancelReservations を付けなければ、予約があっても 409 */
export function removeFamily({ store, runner, trashBin }: RemoveFamilyDeps, chat: Chat, { cancelReservations }: { cancelReservations: boolean }): Promise<RemovedFamily> {
  const ids = [chat, ...store.chats.descendants(chat.id)].map((c) => c.id);
  return store.returnedDrafts.whileRemoving(ids, async () => {
    if (!cancelReservations) return { trashId: trashChat({ store, runner, trashBin }, chat).id, leftovers: [] };
    const held = ids.filter((id) => runner.reservationOf(id) !== null).map((id) => ({ id, after: store.events.latestId(id) ?? 0 }));
    const left = await clearFamilyReservations({ store, runner }, chat, "削除");
    const leftovers = held.flatMap(({ id, after }) => store.events.list(id, { after }).flatMap((e) => (e.type === "notice" && e.data.leftover ? [e.data.message] : [])));
    if (left) return { trashId: trashChat({ store, runner, trashBin }, left).id, leftovers };
    // 始める前だったチャットは、予約を取りやめたときにゴミ箱へ入っている
    const trashId = store.chats.trashIdOf(chat.id);
    if (trashId === null) throw new NotFound("チャットが見つかりません");
    return { trashId, leftovers };
  });
}
