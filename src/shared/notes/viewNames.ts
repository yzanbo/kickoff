import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「ノート」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const NOTES_VIEW_NAME = { id: "notes", label: "ノート", words: ["noto", "nooto", "notes", "memo", "メモ"], common: true } as const satisfies ToolViewName;
