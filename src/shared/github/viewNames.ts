import type { SearchName } from "@shared/foundation/search/searchName";

/** ツールパネルの「GitHub」「CI」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const GITHUB_VIEW_NAMES = {
  github: { label: "GitHub", words: ["ぎっとはぶ", "gittohabu", "pull request", "プルリクエスト", "issue"] },
  ci: { label: "CI", words: ["しーあい", "shiai", "actions", "workflow", "ワークフロー"] },
} as const satisfies Record<string, SearchName>;
