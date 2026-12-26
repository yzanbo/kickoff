// ストレージの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const storageEvents = {
  /** 測った大きさ・消している進み・知らせが変わった（画面は読み直す） */
  storage: event<{}>(),
  /** まとめて消し終えた（設定を閉じていてもトーストで知らせる）。clean = 残ったものがない（あれば、知らせる文は notice/announce で受ける） */
  storage_removed: event<{ text: string; clean: boolean }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof storageEvents> {}
}
