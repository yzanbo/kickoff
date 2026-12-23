// groups の画面の保存（キーは kickoff:groups:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, json } from "@/foundation/ui/storage";

export const storage = defineSettings("groups", {
  /**
   * プロジェクトごとの、グループの列（全プロジェクトのボード）・サイドバーの「No Chat Group」の位置（グループの並びの中で、前にあるグループの数。ボードとリストで共通）。
   * -1（覚えていない）なら、ボードは先頭・リストはいちばん下。
   * 読むのは sidebar と board だが、-1 を位置に直す ungroupedPosition（groupOrder.ts）が groups にあるので groups が持つ（設定の持ち主の決まりは chatList の AGENTS.md）
   */
  ungroupedAt: family(json((v) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined), -1, (v) => v < 0), { ids: true }),
});
