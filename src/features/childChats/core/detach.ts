// 子チャットを親から外す（親のないチャットにする・自分の先祖の子に上げる）。HTTP のルート（POST /api/chats/:id/detach）と AI の update_chat で共通。
// 付け替え（別の子チャット・関係のないチャットの下へ置く）はしない。子チャットの AI が覚えているのは元の親（と先祖）の会話なので、
// 先祖の下までなら「親チャットに渡す」の中身と渡し先の文脈がずれにくい
import { chatName, type Chat } from "@shared/chat/types";
import type { Occupied } from "@shared/foundation/workplaceHold";
import { lineageOf, requireFree, type ChatDetachPort, type ChatStoreDeps } from "@/features/chat/core/index";
import { Invalid } from "@/foundation/core/errors";
import { requireGroupOf } from "@/features/groups/core/index";

/** 外す先: parentId が null なら親のないチャット（groupId のグループへ。null・省略ならグループなし）、先祖の ID ならその子 */
export interface DetachTarget {
  parentId: number | null;
  groupId?: number | null;
  /** アーカイブ済みのものを、一緒に戻す */
  restore?: boolean;
}

/**
 * 子チャットを親から外す。断るもの: 親のないチャット・先祖でない ID（いまの親も。もうその子なので）・親なしでないときのグループ・
 * ほかのプロジェクトのグループ・作業中・作業場所の片付け中（occupiedBy。その下の孫などが作業中でも、外すのはこのチャットだけなので断らない）。
 * 外すと、親のどの発言から聞いたか（parent_event_id）を付け替え（先祖の子に上げるなら上げた先のいちばん新しい記録、親なしなら消す）、
 * 「親と一緒にアーカイブした」印を消し（アーカイブ済みなら、restore でなければアーカイブ済みのまま。親を戻しても一緒には戻らない）、自分の記録にお知らせを、
 * 元の親の記録に child_moved を残す。子孫は一緒についていく（親子のつながりはそのまま）。外したあとのチャットを返す
 */
export function detachChat(store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | "groups">, occupiedBy: (chatId: number) => Occupied | null, chat: Chat, target: DetachTarget): Chat {
  if (chat.parent_chat_id === null) throw new Invalid("親のないチャットです（外せるのは子チャットだけです）");
  const parent = store.chats.get(chat.parent_chat_id);
  // 先祖（いちばん上の親から、親の親まで。自分といまの親は除く）
  const ancestors = lineageOf(store.chats, chat).slice(0, -2);
  const to = target.parentId === null ? null : ancestors.find((a) => a.id === target.parentId);
  if (target.parentId !== null && !to) {
    throw new Invalid(
      target.parentId === chat.parent_chat_id
        ? "もうそのチャットの子チャットです"
        : "上げられるのは、自分の先祖（親の親より上のチャット）の子だけです（ほかのチャットの下へは付け替えられません）",
    );
  }
  const groupId = target.groupId ?? null;
  if (groupId !== null) {
    if (to) throw new Invalid("グループに入れられるのは親のないチャットだけです");
    requireGroupOf(store.groups, groupId, chat.project_id);
  }
  requireFree([chat.id], occupiedBy, "作業中のチャットは親から外せません。終わってから（または中断してから）行ってください");

  // 上げた先では、いまのいちばん新しい記録から聞いたことにする（流れのその下に出す）
  const moved = store.chats.detach(chat.id, to?.id ?? null, groupId, to ? store.events.latestId(to.id) : null);
  const detached = target.restore && moved.archived_at !== null ? store.chats.archive(chat.id, false) : moved;
  const from = parent ? `「${chatName(parent, "ai")}」` : "親チャット";
  store.events.add(chat.id, { type: "notice", message: to ? `${from}から「${chatName(to, "ai")}」の子にしました` : `${from}から外しました` });
  // 元の親の流れには、聞いた記録の下に「外した」ことを残す（そこで何を聞いていたかをたどれるように）
  if (parent) store.events.add(parent.id, { type: "child_moved", chat_id: chat.id, title: chat.title, anchor_event_id: chat.parent_event_id, to_chat_id: to?.id ?? null });
  return detached;
}

/** chat の登録先（AI の update_chat の parent_id）に登録する、親から外す中身 */
export function chatDetachPort(store: Pick<ChatStoreDeps, "chats" | "events" | "projects" | "groups">, occupiedBy: (chatId: number) => Occupied | null): ChatDetachPort {
  return { detach: (chat, target) => detachChat(store, occupiedBy, chat, target) };
}
