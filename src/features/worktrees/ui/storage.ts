// worktrees の画面の保存（キーは kickoff:worktrees:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, flag, number, single, text } from "@/foundation/ui/storage";

export const storage = defineSettings("worktrees", {
  /** 全変更の画面で開いている作業場所（allChangesModel の「プロジェクト:ワークツリーのフォルダ」。本体はフォルダを空に。右サイドバーの変更とは別に覚える） */
  allSelected: single(text(), { ids: true }),
  /** 全変更の画面の左の欄の並びの幅と、隠しているか（右に変更の画面を丸ごと置くので、全 GitHub より狭め） */
  allListWidth: number(380),
  allListHidden: flag(false),
});
