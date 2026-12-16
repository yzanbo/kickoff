// workplaceMove の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「チャット」の欄 */
export const CONFIRM_WORKPLACE_MOVE_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "workplaceMove.confirmMove",
  label: "作業場所を移す前に確かめる",
  words: ["さぎょうばしょをうつすまえにたしかめる", "さぎょうばしょ", "sagyoubasho", "うつす", "utsusu", "たしかめる", "tashikameru", "確認", "workplace", "worktree", "move", "confirm"],
} as const satisfies SettingsItemName;

/** workplaceMove の設定の名前の束（画面の並び） */
export const WORKPLACE_MOVE_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [CONFIRM_WORKPLACE_MOVE_ITEM_NAME],
};
