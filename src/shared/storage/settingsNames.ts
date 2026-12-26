// storage の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const STORAGE_SECTION_NAME = { scope: "app", id: "storage", label: "ストレージ", words: ["すとれーじ", "sutore-ji", "ようりょう", "youryou", "容量", "空き容量", "storage", "disk"] } as const satisfies SettingsSectionName;
/** アプリの設定の「ストレージ」の欄 */
export const STORAGE_USAGE_ITEM_NAME = { scope: "app", section: "storage", id: "storage-usage", label: "Kickoff の使用容量", words: ["きっくおふのしようようりょう", "しようようりょう", "shiyouryou", "使用量", "usage", "disk"] } as const satisfies SettingsItemName;

/** storage の設定の名前の束（画面の並び） */
export const STORAGE_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [STORAGE_SECTION_NAME],
  items: [STORAGE_USAGE_ITEM_NAME],
};
