// tasks の画面の保存（キーは kickoff:tasks:<名前の kebab>）
import { defineSettings, draftText, family, json } from "@/foundation/ui/storage";

/** 開いているタスクの番号（0 = 一覧を見ている。番号は 1 から） */
const openNumber = () => json((v) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : undefined), 0, (v) => v <= 0);

export const storage = defineSettings("tasks", {
  /** プロジェクトごとの、ツールパネルのタスクの画面で開いている 1 件（チャットの右の欄とは別に覚える） */
  panelOpen: family(openNumber(), { ids: true }),
  /** プロジェクトごとの、タスクの画面だけの別ウィンドウで開いている 1 件（ツールパネルとは別に覚える: ⌘K の ⌘↵ で開いても、本体のツールパネルを動かさない） */
  windowOpen: family(openNumber(), { ids: true }),
  /** チャットごとの、チャットの右の欄のタスクの画面で開いている 1 件 */
  chatOpen: family(openNumber(), { ids: true }),
  /** ⚙ の「タスクの頼み方」の保存していない書きかけ（キーは「プロジェクト:種類」。保存した・既定に戻した・プロジェクトを消したら消す。settings/useTaskPrompt.ts） */
  promptDraft: family(draftText(), { ids: true }),
});
