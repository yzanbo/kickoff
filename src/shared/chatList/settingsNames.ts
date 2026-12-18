// chatList の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄（id は画面の目印と ⌘K の行の鍵なので、名前を変えても変えない） */
export const ACTIVE_CHATS_GROUPING_ITEM_NAME = {
  scope: "app",
  section: "display",
  id: "chatList.stateChatsGrouping",
  label: "状態ごとの一覧のまとめ方",
  words: ["じょうたいごとのいちらんのまとめかた", "joutaigoto", "matomekata", "たすくべつ", "ぷろじぇくとべつ", "まとめない", "state", "group", "grouping", "task"],
} as const satisfies SettingsItemName;

/** chatList の設定の名前の束（画面の並び） */
export const CHAT_LIST_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [ACTIVE_CHATS_GROUPING_ITEM_NAME],
};
