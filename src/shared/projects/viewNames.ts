import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「ゴミ箱」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const TRASH_VIEW_NAME = { id: "trash", label: "ゴミ箱", words: ["ごみばこ", "gomibako", "trash"], common: true } as const satisfies ToolViewName;
