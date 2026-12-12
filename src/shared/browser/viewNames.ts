import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「ブラウザ」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const BROWSER_VIEW_NAME = { label: "ブラウザ", words: ["burauza", "browser", "web", "ウェブ"] } as const satisfies SearchName;
