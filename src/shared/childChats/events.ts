// 子チャットの SSE の種類（device = 端末にも届ける）
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { ChildCard } from "./cards";

export const childChatEvents = {
  /** 子チャットのカード用の要約が変わった（親の流れの中のカードが読む。子チャットの記録・状態が変わるたびに、まとめて丸ごと） */
  child_card: event<{ project_id: number; card: ChildCard }>({ access: "device" }),
  /**
   * 頼んだ依頼文（まとめ）が書けたので、親チャットの入力欄に入れる番（「書けたら渡す」で入力欄に入れるを選んだとき。入れるのは画面なので、
   * Mac のアプリのメインのウィンドウが受けて渡す。今すぐ送る・送信待ちはコアが渡すので、この知らせは出ない）
   */
  child_handoff_due: event<{ project_id: number; chat_id: number; turn_event_id: number }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof childChatEvents> {}
}
