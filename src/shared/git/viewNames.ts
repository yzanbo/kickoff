import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「変更」「履歴」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const GIT_VIEW_NAMES = {
  changes: { label: "変更", words: ["へんこう", "henkou", "diff", "changes", "status"] },
  history: { label: "履歴", words: ["りれき", "rireki", "history", "log", "commits"] },
} as const satisfies Record<string, SearchName>;
