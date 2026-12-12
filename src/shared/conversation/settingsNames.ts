// conversation の設定の項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName } from "@shared/settings/settingsNames";

/** アプリの設定の「表示」の欄 */
export const FONT_SIZE_ITEM_NAME = { scope: "app", section: "display", id: "conversation.fontSize", label: "会話の文字の大きさ", words: ["かいわのもじのおおきさ", "もじのおおきさ", "kaiwa", "moji", "font", "font size"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const WIDE_ITEM_NAME = { scope: "app", section: "display", id: "conversation.wide", label: "会話の横幅", words: ["かいわのよこはば", "よこはば", "kaiwa", "yokohaba", "width", "wide"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const HEADER_ROW_ITEM_NAME = { scope: "app", section: "display", id: "conversation.headerRow", label: "チャットの見出し", words: ["ちゃっとのみだし", "みだし", "midashi", "header"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const HEADER_BADGE_ITEM_NAME = { scope: "app", section: "display", id: "conversation.headerBadge", label: "見出しのバッジ", words: ["みだしのばっじ", "みだし", "midashi", "badge"] } as const satisfies SettingsItemName;
/** アプリの設定の「表示」の欄 */
export const READING_PROMPT_ITEM_NAME = { scope: "app", section: "display", id: "conversation.readingPrompt", label: "読んでいる指示", words: ["よんでいるしじ", "yondeirushiji", "reading", "prompt", "instructions"] } as const satisfies SettingsItemName;
