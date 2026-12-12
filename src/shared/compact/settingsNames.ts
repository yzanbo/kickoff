// compact の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const COMPACT_SECTION_NAME = { scope: "app", id: "compact", label: "圧縮前・圧縮後指示", words: ["あっしゅくまえあっしゅくごしじ", "あっしゅく", "asshuku", "shiji", "compact", "compaction", "prompt"] } as const satisfies SettingsSectionName;
export const PROJECT_COMPACT_SECTION_NAME = { scope: "project", id: "compact", label: "圧縮前・圧縮後指示", words: ["あっしゅくまえあっしゅくごしじ", "あっしゅく", "asshuku", "shiji", "compact", "compaction", "prompt"] } as const satisfies SettingsSectionName;
/** アプリの設定の「チャット」の欄 */
export const AUTO_COMPACT_ITEM_NAME = { scope: "app", section: "chats", id: "compact-auto-compact", label: "自動圧縮を始める量", words: ["じどうあっしゅくをはじめるりょう", "じどうあっしゅく", "jidouasshuku", "auto compact", "autocompact", "context"] } as const satisfies SettingsItemName;
