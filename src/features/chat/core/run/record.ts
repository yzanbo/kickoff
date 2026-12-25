// 記録を足す関数: 店に足し、足した記録でチャットの作業中の状態の印（marks）を進める（実行の受付・1 回の実行・再開の段取りはここから足す）
import type { ChatEvent, ChatEventData } from "@shared/chat/chatEvent";
import type { Outbox } from "@shared/chat/outbox";
import { tx } from "@/foundation/core/db/tx";
import { advanceMarks } from "@/features/chat/core/run/machine/marks";
import type { ChatRun } from "./chatRun";
import type { ChatStoreDeps } from "@/features/chat/core/stores";

export function recordEvent(store: Pick<ChatStoreDeps, "events">, runtime: ChatRun, event: ChatEventData): ChatEvent {
  const saved = store.events.add(runtime.chatId, event);
  runtime.marks = advanceMarks(runtime.marks, saved);
  return saved;
}

/**
 * 送った指示の発言を記録し、同じトランザクションで、その行を除いた箱（box）を保存する（別々に書くと、間で終了したときに文が消えるか、二重に送られる）。
 * メモリの箱は、呼ぶ側がこのあと待ちを挟まずに同じ形へ進める（sending_done・tell_result）
 */
export function recordSent(store: Pick<ChatStoreDeps, "db" | "events" | "outbox">, runtime: ChatRun, event: ChatEventData, box: Outbox): ChatEvent {
  const { chatId } = runtime;
  const saved = tx(store.db, () => {
    const id = store.events.write(chatId, event);
    store.outbox.save(chatId, box);
    return store.events.get(id)!;
  });
  store.events.publish(chatId, saved);
  runtime.marks = advanceMarks(runtime.marks, saved);
  return saved;
}
