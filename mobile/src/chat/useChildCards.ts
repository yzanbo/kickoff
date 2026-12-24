// 親チャットの、直接の子チャットのカード用の要約（コアが子チャットの記録の終わりから作る。子チャットの記録は読まない）。
// つながるたびに読み直し、本体の知らせ（child_card）でその場で直す。要約の API のない前の版の本体では空のまま（カードはチャットの行だけで描く）
import type { ChildCard } from "@shared/childChats/cards";
import { applyChildCard } from "../lib/childCards";
import type { HostSession } from "../state/hostSession";
import { useHostQuery } from "../state/useHostQuery";

const NO_CARDS: ChildCard[] = [];

export function useChildCards(session: HostSession | null, chatId: number): ChildCard[] {
  return useHostQuery(session, chatId, async (client) => (await client.api("GET /api/chats/:chatId/child-cards", { params: { chatId } })).cards, {
    initial: NO_CARDS,
    onEvent: (cards, e) => applyChildCard(cards, chatId, e),
  }).data;
}
