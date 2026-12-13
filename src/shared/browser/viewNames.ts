import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「ブラウザ」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const BROWSER_VIEW_NAME = { id: "browser", label: "ブラウザ", words: ["burauza", "browser", "web", "ウェブ"], common: true } as const satisfies ToolViewName;
