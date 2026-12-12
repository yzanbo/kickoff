// updates の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const ABOUT_SECTION_NAME = { scope: "app", id: "about", label: "Kickoff について", words: ["きっくおふについて", "kickoff", "about", "version", "ばーじょん", "update", "こうしん", "更新", "アップデート"] } as const satisfies SettingsSectionName;
