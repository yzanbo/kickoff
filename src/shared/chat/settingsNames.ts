// chat の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const CHATS_SECTION_NAME = { scope: "app", id: "chats", label: "チャット", words: ["chatto", "chat", "chats", "archive"] } as const satisfies SettingsSectionName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const ARCHIVE_CLEANUP_ITEM_NAME = { scope: "app", section: "trash", id: "chat-archive-cleanup", label: "アーカイブ済みのチャットを整理", words: ["あーかいぶずみのちゃっとをせいり", "せいり", "seiri", "archive", "archived", "cleanup"] } as const satisfies SettingsItemName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const ORPHAN_SESSIONS_ITEM_NAME = { scope: "app", section: "trash", id: "chat-orphan-sessions", label: "どのチャットも使っていない会話記録", words: ["どのちゃっともつかっていないかいわきろく", "かいわきろく", "kaiwakiroku", "session", "sessions", "orphan"] } as const satisfies SettingsItemName;
