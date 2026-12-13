// notes の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const NOTES_SECTION_NAME = { scope: "app", id: "notes", label: "ノート", words: ["nooto", "noto", "notes", "note", "memo", "メモ"] } as const satisfies SettingsSectionName;

/** 「ノート」の節が自分で描く項目（画面の上から順） */
export const NOTES_SAVE_DIR_ITEM_NAME = {
  scope: "app",
  section: "notes",
  id: "notes.saveDir",
  label: "ノートの保存先",
  words: ["のーとのほぞんさき", "ほぞんさき", "hozonsaki", "notes folder", "save location", "folder", "icloud"],
} as const satisfies SettingsItemName;
export const COMMON_NOTES_DIR_ITEM_NAME = {
  scope: "app",
  section: "notes",
  id: "notes.commonDir",
  label: "共通のノートのフォルダ",
  words: ["きょうつうののーとのふぉるだ", "きょうつう", "kyoutsuu", "common notes", "common folder", "_common", "folder"],
} as const satisfies SettingsItemName;
export const CONFIRM_NOTE_TRASH_ITEM_NAME = {
  scope: "app",
  section: "notes",
  id: "notes.confirmTrash",
  label: "ノートをゴミ箱に入れる前に確かめる",
  words: ["のーとをごみばこにいれるまえにたしかめる", "たしかめる", "かくにん", "gomibako", "confirm", "trash", "delete", "確認"],
} as const satisfies SettingsItemName;
/** 「ノート」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const NOTES_DRAWN_ITEMS: readonly SettingsItemName[] = [NOTES_SAVE_DIR_ITEM_NAME, COMMON_NOTES_DIR_ITEM_NAME, CONFIRM_NOTE_TRASH_ITEM_NAME];
/** アプリの設定の「表示」の欄 */
export const NOTE_OPEN_ITEM_NAME = { scope: "app", section: "display", id: "notes.openIn", label: "チャットからノートを開く場所", words: ["ちゃっとからのーとをひらくばしょ", "ひらくばしょ", "hirakubasho", "note", "notes", "open"] } as const satisfies SettingsItemName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const COMMON_NOTES_TRASH_ITEM_NAME = { scope: "app", section: "trash", id: "notes.commonTrash", label: "ゴミ箱（共通のノート）", words: ["ごみばこきょうつうののーと", "きょうつう", "kyoutsuu", "gomibako", "trash", "common"] } as const satisfies SettingsItemName;
/** プロジェクトの設定の「基本情報」の欄 */
export const NOTE_DIR_ITEM_NAME = { scope: "project", section: "basic", id: "notes.noteDir", label: "ノートフォルダ", words: ["nootoforuda", "notes", "note folder", "folder", "dir"] } as const satisfies SettingsItemName;

/** notes の設定の名前の束（画面の並び） */
export const NOTES_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [NOTES_SECTION_NAME],
  items: [NOTE_OPEN_ITEM_NAME, ...NOTES_DRAWN_ITEMS, COMMON_NOTES_TRASH_ITEM_NAME, NOTE_DIR_ITEM_NAME],
};
