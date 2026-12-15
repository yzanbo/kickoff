// subagents の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const SUBAGENT_OPEN_ITEM_NAME = { scope: "app", section: "display", id: "subagents.openIn", label: "サブエージェントを開く場所", words: ["さぶえーじぇんとをひらくばしょ", "ひらくばしょ", "hirakubasho", "subagent", "open"] } as const satisfies SettingsItemName;

export const SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME = {
  scope: "app",
  section: "display",
  id: "subagents.confirmArchive",
  label: "サブエージェントをアーカイブする前に確かめる",
  words: ["さぶえーじぇんとをあーかいぶするまえにたしかめる", "確認", "たしかめる", "subagent", "archive", "confirm"],
} as const satisfies SettingsItemName;

/** subagents の設定の名前の束（画面の並び） */
export const SUBAGENTS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [SUBAGENT_OPEN_ITEM_NAME, SUBAGENT_CONFIRM_ARCHIVE_ITEM_NAME],
};
