// composer の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const COMPOSER_COMPACT_ITEM_NAME = { scope: "app", section: "display", id: "composer.compact", label: "チャット欄", words: ["ちゃっとらん", "chattoran", "composer", "input", "にゅうりょくらん", "入力欄", "おおきさ", "size"] } as const satisfies SettingsItemName;

/** アプリの設定の「表示」の欄: 入力欄の要約の入れ方 */
export const COMPOSER_SUMMARY_ITEM_NAME = { scope: "app", section: "display", id: "composer.summaryAutoReplace", label: "入力欄の要約", words: ["にゅうりょくらんのようやく", "ようやく", "youyaku", "summary", "summarize", "要約", "おきかえる"] } as const satisfies SettingsItemName;

/** composer の設定の名前の束（画面の並び） */
export const COMPOSER_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [],
  items: [COMPOSER_COMPACT_ITEM_NAME, COMPOSER_SUMMARY_ITEM_NAME],
};
