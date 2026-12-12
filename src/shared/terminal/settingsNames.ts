// terminal の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const TERMINAL_SECTION_NAME = { scope: "app", id: "terminal", label: "ターミナル", words: ["taaminaru", "terminal", "shell", "シェル"] } as const satisfies SettingsSectionName;
