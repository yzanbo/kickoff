import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「ゴミ箱」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const TRASH_VIEW_NAME = { label: "ゴミ箱", words: ["ごみばこ", "gomibako", "trash"] } as const satisfies SearchName;
