// terminal の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const TERMINAL_SECTION_NAME = { scope: "app", id: "terminal", label: "ターミナル", words: ["taaminaru", "terminal", "shell", "シェル"] } as const satisfies SettingsSectionName;

/** 「ターミナル」の節が自分で描く項目 */
export const EXTERNAL_TERMINAL_ITEM_NAME = {
  scope: "app",
  section: "terminal",
  id: "terminal.externalApp",
  label: "外部のターミナル",
  words: ["がいぶのたーみなる", "がいぶ", "gaibu", "external terminal", "terminal app", "iterm", "ghostty", "warp"],
} as const satisfies SettingsItemName;
