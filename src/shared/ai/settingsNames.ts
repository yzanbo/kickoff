// ai の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const USAGE_SECTION_NAME = { scope: "app", id: "usage", label: "使用状況", words: ["しようじょうきょう", "shiyoujoukyou", "usage", "limits", "quota", "plan", "プラン", "しようりょう", "使用量"] } as const satisfies SettingsSectionName;
export const CONNECTION_SECTION_NAME = { scope: "app", id: "connection", label: "接続", words: ["せつぞく", "setsuzoku", "connection", "login", "ログイン", "cli", "account", "アカウント"] } as const satisfies SettingsSectionName;
export const AI_DEFAULTS_SECTION_NAME = { scope: "app", id: "ai", label: "AI の既定", words: ["えーあいのきてい", "きてい", "kitei", "ai", "defaults", "model", "モデル", "provider"] } as const satisfies SettingsSectionName;
export const PROJECT_AI_SECTION_NAME = { scope: "project", id: "ai", label: "AI", words: ["えーあい", "ai", "model", "モデル", "provider"] } as const satisfies SettingsSectionName;
