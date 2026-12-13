// browser の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const BROWSER_SECTION_NAME = { scope: "app", id: "browser", label: "ブラウザの拡張機能", words: ["ぶらうざのかくちょうきのう", "かくちょうきのう", "kakuchoukinou", "burauza", "browser", "extension", "extensions"] } as const satisfies SettingsSectionName;

/** 「ブラウザの拡張機能」の節が自分で描く項目（画面の上から順。どれもデスクトップアプリだけで、よく使う拡張機能はまだ足していないものがあるときだけ出る） */
export const ADDED_EXTENSIONS_ITEM_NAME = {
  scope: "app",
  section: "browser",
  id: "browser.addedExtensions",
  label: "追加した拡張機能",
  words: ["ついかしたかくちょうきのう", "かくちょうきのう", "kakuchoukinou", "installed extensions", "extensions", "remove", "さくじょ"],
} as const satisfies SettingsItemName;
export const KNOWN_EXTENSIONS_ITEM_NAME = {
  scope: "app",
  section: "browser",
  id: "browser.knownExtensions",
  label: "よく使う拡張機能",
  words: ["よくつかうかくちょうきのう", "かくちょうきのう", "kakuchoukinou", "recommended extensions", "react devtools", "web store", "うぇぶすとあ", "chrome"],
} as const satisfies SettingsItemName;
export const EXTENSION_FOLDER_ITEM_NAME = {
  scope: "app",
  section: "browser",
  id: "browser.extensionFolder",
  label: "フォルダを指定…",
  words: ["ふぉるだをしてい", "してい", "shitei", "load unpacked", "unpacked extension", "folder", "かくちょうきのうをついか"],
} as const satisfies SettingsItemName;
/** 「ブラウザの拡張機能」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const BROWSER_DRAWN_ITEMS: readonly SettingsItemName[] = [ADDED_EXTENSIONS_ITEM_NAME, KNOWN_EXTENSIONS_ITEM_NAME, EXTENSION_FOLDER_ITEM_NAME];

/** browser の設定の名前の束（画面の並び） */
export const BROWSER_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [BROWSER_SECTION_NAME],
  items: [...BROWSER_DRAWN_ITEMS],
};
