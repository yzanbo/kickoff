// 親の流れの中に出す、子チャットのチップ（カード・ゴミ箱にある子の 1 行・外した子のお知らせ）と、その置き場のもとになる聞いた記録
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { TrashedChildCard } from "@shared/childChats/cards";

/** 流れの中の 1 つのチップ */
export type ChildCardSlot =
  /** 子チャットのカード */
  | { kind: "chat"; chatId: number }
  /** ゴミ箱にある子チャット（「削除しました · 戻す」） */
  | { kind: "trashed"; card: TrashedChildCard }
  /** 親から外した・上の親チャットへ移した子チャットのお知らせ */
  | { kind: "moved"; event: ChatEventOf<"child_moved"> };

/** チップと、その聞いた記録（anchor。null = 親に記録がまだないときに作った = 流れの先頭）・並べる順（子チャットの ID = 作った順） */
export interface AnchoredSlot {
  anchor: number | null;
  order: number;
  slot: ChildCardSlot;
}

/** チップの React の key */
export const slotKey = (slot: ChildCardSlot): string => (slot.kind === "chat" ? `c${slot.chatId}` : slot.kind === "trashed" ? `t${slot.card.chat_id}` : `m${slot.event.id}`);

/**
 * 親チャットの流れに出すチップを集める: 直接の子チャット（アーカイブしたものも）・ゴミ箱にある子・外した子のお知らせ（親の記録の child_moved）。
 * 外したあとで同じ親の下に戻ることはないので、いまの子・ゴミ箱の子にいるチャットのお知らせは出さない（先祖の子に上げたあと、そこから見たチップと重ねない）
 */
export function anchoredSlotsOf(children: readonly Chat[], trashed: readonly TrashedChildCard[], events: readonly ChatEvent[]): AnchoredSlot[] {
  const present = new Set([...children.map((c) => c.id), ...trashed.map((t) => t.chat_id)]);
  const moved = events.flatMap((e) => (e.type === "child_moved" && !present.has(e.data.chat_id) ? [e] : []));
  return [
    ...children.map((c): AnchoredSlot => ({ anchor: c.parent_event_id, order: c.id, slot: { kind: "chat", chatId: c.id } })),
    ...trashed.map((card): AnchoredSlot => ({ anchor: card.parent_event_id, order: card.chat_id, slot: { kind: "trashed", card } })),
    ...moved.map((event): AnchoredSlot => ({ anchor: event.data.anchor_event_id, order: event.data.chat_id, slot: { kind: "moved", event } })),
  ];
}
