// composer の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const COMPOSER_COMPACT_ITEM_NAME = { scope: "app", section: "display", id: "composer.compact", label: "チャット欄", words: ["ちゃっとらん", "chattoran", "composer", "input", "にゅうりょくらん", "入力欄", "おおきさ", "size"] } as const satisfies SettingsItemName;
