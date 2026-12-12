// projects の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const BASIC_SECTION_NAME = { scope: "project", id: "basic", label: "基本情報", words: ["きほんじょうほう", "kihonjouhou", "basic", "general", "name", "なまえ", "folder", "フォルダ"] } as const satisfies SettingsSectionName;
export const REFERENCES_SECTION_NAME = { scope: "project", id: "refs", label: "参照資料", words: ["さんしょうしりょう", "sanshoushiryou", "references", "refs", "docs"] } as const satisfies SettingsSectionName;
export const DELETE_SECTION_NAME = { scope: "project", id: "danger", label: "削除", words: ["さくじょ", "sakujo", "delete", "remove"] } as const satisfies SettingsSectionName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const TRASHED_PROJECTS_ITEM_NAME = { scope: "app", section: "trash", id: "projects-trashed", label: "ゴミ箱のプロジェクト", words: ["ごみばこのぷろじぇくと", "gomibako", "trash", "trashed", "projects"] } as const satisfies SettingsItemName;
