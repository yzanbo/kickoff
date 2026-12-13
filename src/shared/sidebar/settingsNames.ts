// sidebar の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const SIDEBAR_SECTION_NAME = { scope: "app", id: "sidebar", label: "サイドバー", words: ["saidobaa", "sidebar", "view", "ビュー"] } as const satisfies SettingsSectionName;
/** アプリの設定の「表示」の欄 */
export const NAV_ROWS_ITEM_NAME = { scope: "app", section: "display", id: "sidebar.navRows", label: "サイドバーの上に表示する行", words: ["さいどばーのうえにひょうじするぎょう", "うえのぎょう", "uenogyou", "sidebar", "nav", "rows"] } as const satisfies SettingsItemName;

/** 「サイドバー」の節が自分で描く、ビューの一覧（名前は一覧の見出し。1 件ずつのビューは利用者のデータなので項目にしない） */
export const SIDEBAR_VIEWS_ITEM_NAME = {
  scope: "app",
  section: "sidebar",
  id: "sidebar.views",
  label: "サイドバーのビュー",
  words: ["さいどばーのびゅー", "びゅー", "byuu", "views", "sidebar view", "あたらしいびゅー", "new view", "tabs"],
} as const satisfies SettingsItemName;
/** 「サイドバー」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const SIDEBAR_DRAWN_ITEMS: readonly SettingsItemName[] = [SIDEBAR_VIEWS_ITEM_NAME];

/** sidebar の設定の名前の束（画面の並び） */
export const SIDEBAR_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [SIDEBAR_SECTION_NAME],
  items: [NAV_ROWS_ITEM_NAME, ...SIDEBAR_DRAWN_ITEMS],
};
