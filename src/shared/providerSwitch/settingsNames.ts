// providerSwitch の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「チャット」の欄 */
export const CONFIRM_PROVIDER_SWITCH_ITEM_NAME = {
  scope: "app",
  section: "chats",
  id: "providerSwitch.confirmSwitch",
  label: "AI を切り替える前に確かめる",
  words: ["えーあいをきりかえるまえにたしかめる", "きりかえる", "kirikaeru", "たしかめる", "tashikameru", "確認", "ai", "provider", "switch", "confirm"],
} as const satisfies SettingsItemName;

/** providerSwitch の設定の名前の束（画面の並び） */
export const PROVIDER_SWITCH_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [CONFIRM_PROVIDER_SWITCH_ITEM_NAME],
};
