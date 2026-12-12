import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「タスク」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const TASKS_VIEW_NAME = { label: "タスク", words: ["tasuku", "tasks", "todo"] } as const satisfies SearchName;
