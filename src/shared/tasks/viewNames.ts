import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「タスク」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const TASKS_VIEW_NAME = { id: "tasks", label: "タスク", words: ["tasuku", "tasks", "todo"], common: true } as const satisfies ToolViewName;
