// chatPanel の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const TAB_ROW_ITEM_NAME = { scope: "app", section: "display", id: "chatPanel.tabRow", label: "チャットのタブの列", words: ["ちゃっとのたぶのれつ", "たぶのれつ", "tabunoretsu", "tab", "tabs", "tab bar"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const VIEW_BUTTON_ITEM_NAME = { scope: "app", section: "display", id: "chatPanel.viewButton", label: "タブの列の「表示」ボタン", words: ["たぶのれつのひょうじぼたん", "ひょうじぼたん", "hyoujibotan", "view", "button"] } as const satisfies SettingsItemName;

/** chatPanel の設定の名前の束（画面の並び） */
export const CHAT_PANEL_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [TAB_ROW_ITEM_NAME, VIEW_BUTTON_ITEM_NAME],
};
