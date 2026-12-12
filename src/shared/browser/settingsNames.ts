// browser の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const BROWSER_SECTION_NAME = { scope: "app", id: "browser", label: "ブラウザの拡張機能", words: ["ぶらうざのかくちょうきのう", "かくちょうきのう", "kakuchoukinou", "burauza", "browser", "extension", "extensions"] } as const satisfies SettingsSectionName;
