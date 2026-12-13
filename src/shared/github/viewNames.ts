import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「GitHub」「CI」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const GITHUB_VIEW_NAMES = {
  github: { id: "github", label: "GitHub", words: ["ぎっとはぶ", "gittohabu", "pull request", "プルリクエスト", "issue"] },
  ci: { id: "ci", label: "CI", words: ["しーあい", "shiai", "actions", "workflow", "ワークフロー"] },
} as const satisfies Record<string, ToolViewName>;
