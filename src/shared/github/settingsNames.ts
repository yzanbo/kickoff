// github の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const GITHUB_SECTION_NAME = { scope: "project", id: "github", label: "GitHub", words: ["ぎっとはぶ", "github", "pr", "ci", "account", "アカウント"] } as const satisfies SettingsSectionName;
