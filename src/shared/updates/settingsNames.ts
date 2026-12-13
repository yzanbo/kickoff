// updates の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const ABOUT_SECTION_NAME = { scope: "app", id: "about", label: "Kickoff について", words: ["きっくおふについて", "kickoff", "about", "version", "ばーじょん", "update", "こうしん", "更新", "アップデート"] } as const satisfies SettingsSectionName;

/** 「Kickoff について」の節が自分で描く項目（画面の上から順。どれもデスクトップアプリだけで、自動の確かめと確認のボタンは配ったアプリだけ） */
export const APP_VERSION_ITEM_NAME = {
  scope: "app",
  section: "about",
  id: "updates.version",
  label: "バージョン",
  words: ["baajon", "version", "build", "びるどばんごう", "sha", "about"],
} as const satisfies SettingsItemName;
export const AUTO_CHECK_UPDATES_ITEM_NAME = {
  scope: "app",
  section: "about",
  id: "updates.autoCheck",
  label: "新しいバージョンを自動で確かめる",
  words: ["あたらしいばーじょんをじどうでたしかめる", "じどう", "jidou", "auto update", "automatic updates", "こうしん", "あっぷでーと"],
} as const satisfies SettingsItemName;
export const CHECK_UPDATES_ITEM_NAME = {
  scope: "app",
  section: "about",
  id: "updates.check",
  label: "アップデートを確認",
  words: ["あっぷでーとをかくにん", "かくにん", "kakunin", "check for updates", "update", "こうしん", "upgrade"],
} as const satisfies SettingsItemName;
/** 「Kickoff について」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const ABOUT_DRAWN_ITEMS: readonly SettingsItemName[] = [APP_VERSION_ITEM_NAME, AUTO_CHECK_UPDATES_ITEM_NAME, CHECK_UPDATES_ITEM_NAME];

/** updates の設定の名前の束（画面の並び） */
export const UPDATES_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [ABOUT_SECTION_NAME],
  items: [...ABOUT_DRAWN_ITEMS],
};
