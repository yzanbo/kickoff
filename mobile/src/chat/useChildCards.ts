// 親チャットの、直接の子チャットのカード用の要約（コアが子チャットの記録の終わりから作る。子チャットの記録は読まない）。
// つながるたびに読み直し、本体の知らせ（child_card）でその場で直す。要約の API のない前の版の本体では空のまま（カードはチャットの行だけで描く）
import { useEffect, useState } from "react";
import type { ChildCard } from "@shared/childChats/cards";
import { applyChildCard } from "../lib/childCards";
import type { HostSession } from "../state/hostSession";

export function useChildCards(session: HostSession | null, chatId: number): ChildCard[] {
  const [cards, setCards] = useState<ChildCard[]>([]);
  useEffect(() => {
    if (!session) return;
    const load = () =>
      void session.client
        .api("GET /api/chats/:chatId/child-cards", { params: { chatId } })
        .then((r) => setCards(r.cards))
        .catch(() => {});
    if (session.state.kind === "open") load();
    const offOpen = session.onOpen(load);
    const offEvent = session.onEvent((e) => setCards((c) => applyChildCard(c, chatId, e)));
    return () => {
      offOpen();
      offEvent();
    };
  }, [session, chatId]);
  return cards;
}
