// devices の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const MOBILE_SECTION_NAME = { scope: "app", id: "mobile", label: "スマホ連携", words: ["すまほれんけい", "れんけい", "sumaho", "renkei", "mobile", "phone", "pairing", "ペアリング"] } as const satisfies SettingsSectionName;
/** アプリの設定の「接続」の欄 */
export const SERVER_STATUS_ITEM_NAME = { scope: "app", section: "connection", id: "devices.server", label: "Kickoff サーバー", words: ["きっくおふさーばー", "saabaa", "server", "kickoff", "core"] } as const satisfies SettingsItemName;
