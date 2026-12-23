// groups の画面の保存（キーは kickoff:groups:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, json } from "@/foundation/ui/storage";
import { parseUngroupedSpot, type SavedUngroupedSpot } from "./groupOrder";

export const storage = defineSettings("groups", {
  /**
   * プロジェクトごとの、グループの列（全プロジェクトのボード）・サイドバーの「No Chat Group」の位置（前にあるグループの ID か、いちばん下。ボードとリストで共通）。
   * null（覚えていない）なら、ボードは先頭・リストはいちばん下。
   * 読むのは sidebar と board だが、覚えた値を位置に直す ungroupedPosition（groupOrder.ts）が groups にあるので groups が持つ（設定の持ち主の決まりは chatList の AGENTS.md）
   */
  ungroupedAt: family(json<SavedUngroupedSpot>(parseUngroupedSpot, null, (v) => v === null), { ids: true }),
});
