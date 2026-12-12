// projectTrust の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const TRUST_SECTION_NAME = { scope: "project", id: "trust", label: "信頼", words: ["しんらい", "shinrai", "trust", "mcp"] } as const satisfies SettingsSectionName;
