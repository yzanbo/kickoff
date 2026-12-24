// 子チャットのカード用の要約の店（親チャットごと。親の流れの中のカードが読む）。親の画面は子チャットの記録を読まず、コアが作った要約だけを持つ。
// 変わりは SSE の child_card で直し、ゴミ箱の出し入れ（入れた・戻した・消えた）と、親がほかのプロジェクトへ移ったとき（ゴミ箱の子は親から外れる）は取り直す
import type { ChildCard, ChildCardsResponse, TrashedChildCard } from "@shared/childChats/cards";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { childChatsApi } from "@/features/childChats/ui/api";

export const childCardsStore = createKeyedStore<number, ChildCardsResponse>({
  load: (parentId) => childChatsApi("GET /api/chats/:chatId/child-cards", { params: { chatId: parentId } }),
  reduce: {
    child_card: (data, event, parentId) => (event.card.parent_chat_id === parentId ? { ...data, cards: [...data.cards.filter((c) => c.chat_id !== event.card.chat_id), event.card] } : data),
  },
  reloadOn: { trash: true, chat_event: ({ event }, parentId) => event.type === "workplace_moved" && event.chat_id === parentId },
});

const NO_TRASHED: readonly TrashedChildCard[] = Object.freeze([]);

/** 親チャットの子チャットの要約（子チャットの ID → 要約。届くまで・親がない（parentId が null）なら undefined） */
export function useChildCard(parentId: number | null | undefined, childId: number): ChildCard | undefined {
  return useKeyedStore(childCardsStore, parentId ?? undefined).data?.cards.find((c) => c.chat_id === childId);
}

/** 親チャットの、ゴミ箱にある子チャット（届くまでは空） */
export function useTrashedChildren(parentId: number): readonly TrashedChildCard[] {
  return useKeyedStore(childCardsStore, parentId).data?.trashed ?? NO_TRASHED;
}
