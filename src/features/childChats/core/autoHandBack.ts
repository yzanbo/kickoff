// 頼んだ依頼文（まとめ）が書けたら、自動で親チャットに渡す（「まとめを書いてもらって渡す」。渡し方は頼んだ発言の handoff_auto）
import { autoHandoffVia } from "@shared/chat/handoff";
import type { HandoffVia } from "@shared/chat/chatEvent";
import type { Bus } from "@/foundation/core/bus";
import type { ChatRunPort, ChatStoreDeps } from "@/features/chat/core/index";
import { handBackToParent } from "./handBack";

interface Due {
  via: HandoffVia;
  turnEventId: number;
}

/**
 * 子チャットの作業が最後まで終わったら、その作業が「書けたら渡す」の頼みに答えたものかを見て（autoHandoffVia）、親チャットに渡す。
 * 今すぐ送る・送信待ちはここで渡す。入力欄に入れるのは画面なので child_handoff_due で頼む（受ける画面がなければ渡さずに残り、作業の終わりのボタンで渡せる）。
 * 渡すのは、チャットが作業中でなくなってから（作業の終わりの記録は、状態が変わるより先に届く。先に渡すと、渡して既読にしたあとで未読が付く）。
 * 親が作業場所の片付け中なら、送信待ちに留めて片付けのあとに送る。渡せなかったとき（親がアーカイブ済みなど）は何もしない（作業の終わりのボタンで渡すと、理由が出る）。止める関数を返す
 */
export function watchAutoHandBack(deps: { bus: Bus; store: Pick<ChatStoreDeps, "chats" | "events" | "projects">; runner: ChatRunPort }): () => void {
  const { bus, store, runner } = deps;
  /** 作業中でなくなるのを待っている分（チャットの ID → 渡し方と作業の終わり） */
  const waiting = new Map<number, Due>();
  const hand = (chatId: number, due: Due) => {
    const chat = store.chats.get(chatId);
    if (!chat || chat.parent_chat_id === null || chat.status !== "completed") return;
    if (due.via === "composer") bus.publish({ type: "child_handoff_due", project_id: chat.project_id, chat_id: chat.id, turn_event_id: due.turnEventId });
    else void handBackToParent({ store, runner }, chat, { via: due.via, turn_event_id: due.turnEventId }, { keepWhenHeld: true }).catch(() => {});
  };
  return bus.subscribe((e) => {
    if (e.type === "chat_deleted") return void waiting.delete(e.id);
    if (e.type === "chat") {
      const due = waiting.get(e.chat.id);
      if (!due || e.chat.status === "running") return;
      waiting.delete(e.chat.id);
      return hand(e.chat.id, due);
    }
    if (e.type !== "chat_event" || e.event.type !== "result" || e.event.data.status !== "completed") return;
    const chat = store.chats.get(e.event.chat_id);
    if (!chat || chat.parent_chat_id === null) return;
    const turnEventId = e.event.id;
    const [previous] = store.events.resultIdsBefore(chat.id, turnEventId, 1);
    const via = autoHandoffVia(store.events.list(chat.id, { ...(previous !== undefined ? { after: previous } : {}), mainOnly: true }), turnEventId);
    if (!via) return;
    if (chat.status === "running") waiting.set(chat.id, { via, turnEventId });
    else hand(chat.id, { via, turnEventId });
  });
}
