import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「DB」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const DATABASE_VIEW_NAME = { label: "DB", words: ["でーたべーす", "detabesu", "database", "sql"] } as const satisfies SearchName;
