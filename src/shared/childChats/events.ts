// 子チャットの SSE の種類（device = 端末にも届ける）
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { ChildCard } from "./cards";

export const childChatEvents = {
  /** 子チャットのカード用の要約が変わった（親の流れの中のカードが読む。子チャットの記録・状態が変わるたびに、まとめて丸ごと） */
  child_card: event<{ project_id: number; card: ChildCard }>({ access: "device" }),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof childChatEvents> {}
}
