// タスクの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { TaskBranchSettings } from "./branches";
import type { TaskPrompt } from "./prompts";

export const taskEvents = {
  /**
   * プロジェクトのタスク・タスク候補・確かめが変わった（一覧と開いている 1 件を取り直す）。number は変わったタスク（いくつも・タスク候補・分からなければ null）。
   * フォルダの中のファイルの変化はノートの notes で知らせる（画面はタスクの置き場の中の notes でも取り直す）
   */
  tasks: event<{ project_id: number; number: number | null; deleted?: true }>(),
  /** プロジェクトのタスクの頼み方が変わった（変えたあとの全部の種類。⚙ の欄と 1 件の画面のボタンの頼む文を入れ替える） */
  task_prompts: event<{ project_id: number; prompts: TaskPrompt[] }>(),
  /** プロジェクトのタスク用ブランチ名接頭辞の固定設定が変わった */
  task_branch_settings: event<{ project_id: number; settings: TaskBranchSettings }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof taskEvents> {}
}
