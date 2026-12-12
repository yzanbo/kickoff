// diagnostics の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const DIAGNOSTICS_SECTION_NAME = { scope: "app", id: "diagnostics", label: "診断", words: ["しんだん", "shindan", "diagnostics", "debug", "log", "logs", "ログ"] } as const satisfies SettingsSectionName;
