// AI の設定の SSE の種類（この Mac の画面だけ。端末には送らない）
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { AiConfigScope } from "./types";

export const aiConfigEvents = {
  /** 外からの変更で AI の設定の置き場が変わった（一覧と開いている中身を取り直す） */
  ai_config_changed: event<{ project_id: number | null; scope: AiConfigScope; path: string | null }>({}),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof aiConfigEvents> {}
}
