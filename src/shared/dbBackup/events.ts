// DB の控えの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const dbBackupEvents = {
  /** DB の控えの知らせが変わった（画面は読み直す） */
  db_backup: event<{}>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof dbBackupEvents> {}
}
