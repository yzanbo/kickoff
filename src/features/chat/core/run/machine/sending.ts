// 出す箱から取り出して送っている途中の行（純粋）: 発言を記録するまでは、保存する箱に元の列の先頭へ戻して書く（途中でアプリが終了しても、文が消えないように）
import type { Outbox } from "@shared/chat/outbox";
import type { ChatRunState, SendingRow } from "./types";

/** 取り出した行を、取り出した列の先頭へ戻す（送信待ちの線は 1 つずつ下げる = 戻した行は線より上。もう列にあれば同じ箱） */
export function putBack(box: Outbox, { item, from }: SendingRow): Outbox {
  if (from === "held") return box.now.some((m) => m.id === item.id) ? box : { ...box, now: [item, ...box.now] };
  if (box.later.some((m) => m.id === item.id)) return box;
  return { ...box, later: [item, ...box.later], stops: box.stops.map((k) => k + 1) };
}

/** 保存する箱（送っている途中の行がなければ、そのままの箱） */
export const savedBoxOf = (s: Pick<ChatRunState, "outbox" | "sending">): Outbox => (s.sending ? putBack(s.outbox, s.sending) : s.outbox);
