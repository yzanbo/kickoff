import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「ファイル」「検索」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const FILES_VIEW_NAMES = {
  files: { label: "ファイル", words: ["fairu", "files", "explorer", "エクスプローラー"] },
  search: { label: "検索", words: ["けんさく", "kensaku", "search", "grep", "find"] },
} as const satisfies Record<string, SearchName>;
