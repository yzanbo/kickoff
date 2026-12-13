import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「DB」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const DATABASE_VIEW_NAME = { id: "db", label: "DB", words: ["でーたべーす", "detabesu", "database", "sql"] } as const satisfies ToolViewName;
