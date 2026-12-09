// tasks の画面の保存（キーは kickoff:tasks:<名前の kebab>）
import { defineSettings, family, json } from "@/foundation/ui/storage";

/** 開いているタスクの番号（0 = 一覧を見ている。番号は 1 から） */
const openNumber = () => json((v) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined), 0, (v) => v <= 0);

export const storage = defineSettings("tasks", {
  /** プロジェクトごとの、ツールパネルのタスクの画面で開いている 1 件（チャットの右の欄とは別に覚える） */
  panelOpen: family(openNumber(), { ids: true }),
  /** チャットごとの、チャットの右の欄のタスクの画面で開いている 1 件 */
  chatOpen: family(openNumber(), { ids: true }),
});
