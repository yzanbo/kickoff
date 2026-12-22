// もうすぐ消えるチャットの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const chatExpiryEvents = {
  /** もうすぐ消えるチャットの一覧が変わった（count = 組の数。画面は一覧を読み直す） */
  chat_expiry: event<{ count: number }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof chatExpiryEvents> {}
}
