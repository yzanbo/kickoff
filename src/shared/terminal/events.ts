// ターミナルの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const terminalEvents = {
  /** 外の都合でシェルを止めた（ワークツリーを消した。keys は止めたシェルのキー = タブのキー。画面はどのウィンドウのタブも閉じる） */
  terminals_stopped: event<{ keys: string[] }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof terminalEvents> {}
}
