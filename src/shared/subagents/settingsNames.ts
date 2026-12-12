// subagents の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const SUBAGENT_OPEN_ITEM_NAME = { scope: "app", section: "display", id: "subagents.openIn", label: "サブエージェントを開く場所", words: ["さぶえーじぇんとをひらくばしょ", "ひらくばしょ", "hirakubasho", "subagent", "open"] } as const satisfies SettingsItemName;
