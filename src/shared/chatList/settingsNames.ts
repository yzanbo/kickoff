// chatList の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const STATE_CHATS_GROUPING_ITEM_NAME = { scope: "app", section: "display", id: "chatList.stateChatsGrouping", label: "状態ごとのチャットのまとめ方", words: ["じょうたいごとのちゃっとのまとめかた", "joutaigoto", "matomekata", "state", "group", "grouping"] } as const satisfies SettingsItemName;
