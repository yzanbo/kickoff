// 子チャットのカード用の要約（親の流れの中のカードに出すもの）を、子チャットの記録の終わりのほうから作り、変わったら配る。
// 親の画面は子チャットの記録を読まずにカードを描ける（子チャットが多くても、記録を全部は持たない）
import { childCardOf, type ChildCard, type ChildCardsResponse } from "@shared/childChats/cards";
import type { ChatEventType } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { Bus } from "@/foundation/core/bus";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import type { ChatStoreDeps } from "@/features/chat/core/index";

type CardStore = Pick<ChatStoreDeps, "chats" | "events">;

/** 返答を探す作業の数（いちばん新しい作業に返答がない・止めたときに、その前の作業の返答を出す） */
const CARD_TAIL_TURNS = 3;
/** 終わりのほうから読む種類（最後の返答の区切りになるものと、いまの動き・失敗の理由） */
const TAIL_TYPES: readonly ChatEventType[] = ["user", "text", "tool_use", "result", "error", "approval_resolved"];
/** 作業ごとの実行値（モデル・推論の深さ）を束ねるために読む記録の種類と件数の上限 */
const RUNTIME_TYPES: readonly ChatEventType[] = ["user", "init", "effort", "compact", "result", "provider_switched"];
const CARD_RUNTIME_LIMIT = 200;
/** 知らせが続いたときにまとめる間（作業中は記録が続くので、1 つごとに読み直さない） */
export const CARD_SETTLE_MS = 300;

/** 子チャット 1 つのカード用の要約を読む（読むのは終わりのほうの作業の分だけ。ツールの引数は、いちばん新しい呼び出しだけ中身を読む） */
export function readChildCard(store: CardStore, chat: Chat, parentChatId: number): ChildCard {
  const { events } = store;
  const results = events.resultIdsBefore(chat.id, Number.MAX_SAFE_INTEGER, CARD_TAIL_TURNS + 1);
  const after = results.length > CARD_TAIL_TURNS ? results[results.length - 1] : undefined;
  const light = events.list(chat.id, { ...(after !== undefined ? { after } : {}), mainOnly: true, types: TAIL_TYPES, light: true });
  const lastIndex = light.length - 1;
  // 作業中のいまの動きは引数から文にするので、終わりの呼び出しだけ中身のまま読み直す
  const last = lastIndex >= 0 && light[lastIndex].type === "tool_use" ? events.get(light[lastIndex].id) : null;
  const tail = last ? [...light.slice(0, lastIndex), last] : light;
  const newest = (type: ChatEventType) => events.list(chat.id, { types: [type], desc: true, limit: 1 })[0] ?? null;
  const latestId = events.latestId(chat.id);
  const handoff = newest("handoff");
  return childCardOf(
    {
      chat,
      tail,
      handoff,
      handedEventId: handoff?.type === "handoff" ? handedEventId(store, parentChatId, chat.id, handoff.data.turn_event_id) : null,
      runtimeEvents: events.list(chat.id, { types: RUNTIME_TYPES, desc: true, limit: CARD_RUNTIME_LIMIT, light: true, excludeSubagentEffort: true }).reverse(),
      firstNotice: events.list(chat.id, { types: ["notice"], limit: 1 })[0] ?? null,
      firstUser: events.list(chat.id, { types: ["user"], limit: 1 })[0] ?? null,
      lastActivityAt: latestId === null ? null : (events.get(latestId)?.created_at ?? null),
      aiGeneration: store.chats.aiGeneration(chat.id),
    },
    parentChatId,
  );
}

/**
 * 渡した文の、親の発言: 渡した作業の終わりより後ろの、その子チャットから渡した印（handoff_from）のある、いちばん新しい親の発言。
 * 入力欄に入れてまだ送っていない・送信待ちにあるうちは、発言がまだないので null
 */
function handedEventId(store: CardStore, parentChatId: number, childId: number, turnEventId: number): number | null {
  const said = store.events.list(parentChatId, { after: turnEventId, types: ["user"] });
  return said.findLast((e) => e.type === "user" && e.data.handoff_from?.chat_id === childId)?.id ?? null;
}

/** 親チャットの直接の子チャットのカード用の要約と、ゴミ箱にある子チャット */
export function readChildCards(store: CardStore, parent: Chat): ChildCardsResponse {
  const children = store.chats.descendants(parent.id).filter((c) => c.parent_chat_id === parent.id);
  return {
    cards: children.map((c) => readChildCard(store, c, parent.id)),
    trashed: store.chats.trashedChildren(parent.id),
  };
}

/** 要約が変わりうる知らせ（子チャットの記録・状態・巻き戻し）から、そのチャットの ID */
function chatIdOf(e: BusEvent): number | null {
  if (e.type === "chat_event") return e.event.chat_id;
  if (e.type === "chat") return e.chat.id;
  if (e.type === "chat_events_deleted") return e.chat_id;
  return null;
}

/**
 * 子チャットの記録・状態が変わったら、CARD_SETTLE_MS まとめてから要約を作り直し、前に配ったものと違えば child_card で配る。
 * 止める関数を返す（待っている分は配らない）
 */
export function watchChildCards(deps: { bus: Bus; clock: Pick<Clock, "setTimeout" | "clearTimeout">; store: CardStore }): () => void {
  const { bus, clock, store } = deps;
  const timers = new Map<number, TimerHandle>();
  /** 前に配った要約（JSON。同じなら配らない） */
  const sent = new Map<number, string>();
  /** 親のないチャットだと分かった ID（親のないチャットが子チャットになることはないので、知らせのたびに店を引かない） */
  const roots = new Set<number>();
  const flush = (chatId: number) => {
    timers.delete(chatId);
    const chat = store.chats.get(chatId);
    if (!chat || chat.parent_chat_id === null) return void sent.delete(chatId);
    const card = readChildCard(store, chat, chat.parent_chat_id);
    const text = JSON.stringify(card);
    if (sent.get(chatId) === text) return;
    sent.set(chatId, text);
    bus.publish({ type: "child_card", project_id: chat.project_id, card });
  };
  const schedule = (chatId: number) => {
    if (timers.has(chatId)) return;
    timers.set(
      chatId,
      clock.setTimeout(() => flush(chatId), CARD_SETTLE_MS),
    );
  };
  const unsubscribe = bus.subscribe((e) => {
    if (e.type === "chat_deleted") {
      const timer = timers.get(e.id);
      if (timer) clock.clearTimeout(timer);
      timers.delete(e.id);
      sent.delete(e.id);
      roots.delete(e.id);
      return;
    }
    // 親の発言に、子チャットから渡した印が付いたら、その子の要約（渡した発言の ID）も作り直す
    if (e.type === "chat_event" && e.event.type === "user" && e.event.data.handoff_from) schedule(e.event.data.handoff_from.chat_id);
    const chatId = chatIdOf(e);
    if (chatId === null || timers.has(chatId) || roots.has(chatId)) return;
    const parentId = e.type === "chat" ? e.chat.parent_chat_id : store.chats.get(chatId)?.parent_chat_id;
    if (parentId === null) roots.add(chatId);
    if (parentId == null) return;
    schedule(chatId);
  });
  return () => {
    unsubscribe();
    for (const timer of timers.values()) clock.clearTimeout(timer);
    timers.clear();
  };
}
