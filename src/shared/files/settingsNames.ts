// files の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const FILE_OPEN_ITEM_NAME = {
  scope: "app",
  section: "display",
  id: "files.openIn",
  label: "ファイルを開く場所",
  words: ["ふぁいるをひらくばしょ", "ふぁいる", "ひらくばしょ", "file", "files", "open", "window", "toolpanel"],
} as const satisfies SettingsItemName;

/** files の設定の名前の束（画面の並び） */
export const FILES_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [FILE_OPEN_ITEM_NAME],
};
