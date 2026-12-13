// snippets の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const SNIPPETS_SECTION_NAME = { scope: "app", id: "snippets", label: "定型文", words: ["ていけいぶん", "teikeibun", "snippet", "snippets", "template", "テンプレート"] } as const satisfies SettingsSectionName;
export const PROJECT_SNIPPETS_SECTION_NAME = { scope: "project", id: "snippets", common: true, label: "定型文", words: ["ていけいぶん", "teikeibun", "snippet", "snippets", "template", "テンプレート"] } as const satisfies SettingsSectionName;
/** アプリの設定の「表示」の欄 */
export const SNIPPET_ROW_ITEM_NAME = { scope: "app", section: "display", id: "snippets.row", label: "定型文の列", words: ["ていけいぶんのれつ", "teikeibun", "snippet", "snippets", "row"] } as const satisfies SettingsItemName;

/**
 * 「定型文」の節が自分で描く定型文の一覧（アプリの設定はすべての定型文、プロジェクトの設定はそこで使う定型文で、共通の設定にも出す）。
 * 名前は一覧の上の追加のボタンの文言（1 件ずつは利用者のデータなので項目にしない）
 */
export const SNIPPET_LIST_ITEM_NAMES = {
  app: {
    scope: "app",
    section: "snippets",
    id: "snippets.list",
    label: "定型文を追加",
    words: ["ていけいぶんをついか", "ついか", "tsuika", "add snippet", "new snippet", "すべてのていけいぶん", "edit", "へんしゅう"],
  },
  project: {
    scope: "project",
    section: "snippets",
    id: "snippets.projectList",
    common: true,
    label: "定型文を追加",
    words: ["ていけいぶんをついか", "ついか", "tsuika", "add snippet", "new snippet", "edit", "へんしゅう"],
  },
} as const satisfies Record<"app" | "project", SettingsItemName>;
/** アプリの設定の「定型文」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const SNIPPETS_DRAWN_ITEMS: readonly SettingsItemName[] = [SNIPPET_LIST_ITEM_NAMES.app];
/** プロジェクトの設定の「定型文」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const PROJECT_SNIPPETS_DRAWN_ITEMS: readonly SettingsItemName[] = [SNIPPET_LIST_ITEM_NAMES.project];

/** snippets の設定の名前の束（画面の並び） */
export const SNIPPETS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [SNIPPETS_SECTION_NAME, PROJECT_SNIPPETS_SECTION_NAME],
  items: [SNIPPET_ROW_ITEM_NAME, ...SNIPPETS_DRAWN_ITEMS, ...PROJECT_SNIPPETS_DRAWN_ITEMS],
};
