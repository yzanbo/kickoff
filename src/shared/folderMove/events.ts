// フォルダの引っ越しの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const folderMoveEvents = {
  /** 引っ越しの知らせが変わった（画面は読み直す） */
  folder_move: event<{}>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof folderMoveEvents> {}
}
