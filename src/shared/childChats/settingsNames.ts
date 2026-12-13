// childChats の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const CHILD_OPEN_ITEM_NAME = { scope: "app", section: "display", id: "childChats.openIn", label: "子チャットを開く場所", words: ["こちゃっとをひらくばしょ", "こちゃっと", "kochatto", "child", "open"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const CHILD_CREATE_ITEM_NAME = { scope: "app", section: "display", id: "childChats.create", label: "子チャットを作ったとき", words: ["こちゃっとをつくったとき", "つくったとき", "kochatto", "child", "create"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const HANDOFF_VIA_ITEM_NAME = { scope: "app", section: "display", id: "childChats.handoffVia", label: "親チャットに渡すとき", words: ["おやちゃっとにわたすとき", "わたすとき", "oyachatto", "watasu", "parent", "handoff"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const HANDOFF_AFTER_ITEM_NAME = { scope: "app", section: "display", id: "childChats.handoffAfter", label: "親チャットに渡したあと", words: ["おやちゃっとにわたしたあと", "わたしたあと", "oyachatto", "watashita", "parent", "handoff"] } as const satisfies SettingsItemName;

/** childChats の設定の名前の束（画面の並び） */
export const CHILD_CHATS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [CHILD_OPEN_ITEM_NAME, CHILD_CREATE_ITEM_NAME, HANDOFF_VIA_ITEM_NAME, HANDOFF_AFTER_ITEM_NAME],
};
