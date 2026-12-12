// notifications の設定の節の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsSectionName } from "@shared/settings/settingsNames";

export const NOTIFICATIONS_SECTION_NAME = { scope: "app", id: "notifications", label: "通知", words: ["つうち", "tsuuchi", "notification", "notifications", "sound", "おと", "音"] } as const satisfies SettingsSectionName;
