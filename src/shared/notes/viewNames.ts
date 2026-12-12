import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「ノート」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const NOTES_VIEW_NAME = { label: "ノート", words: ["noto", "nooto", "notes", "memo", "メモ"] } as const satisfies SearchName;
