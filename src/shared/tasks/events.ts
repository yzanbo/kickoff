// タスクの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const taskEvents = {
  /**
   * プロジェクトのタスク・受け箱・確かめが変わった（一覧と開いている 1 件を取り直す）。number は変わったタスク（いくつも・受け箱・分からなければ null）。
   * フォルダの中のファイルの変化はノートの notes で知らせる（画面は「タスク/」の中の notes でも取り直す）
   */
  tasks: event<{ project_id: number; number: number | null }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof taskEvents> {}
}
