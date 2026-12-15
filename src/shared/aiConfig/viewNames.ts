import type { ToolViewName } from "@shared/palette/names";

/** ツールパネルの「AI の設定」の画面の名前と探す言葉（画面の登録・⌘K・AI の探すツールが読む） */
export const AI_CONFIG_VIEW_NAME = {
  id: "ai-config",
  label: "AI の設定",
  words: ["えーあいのせってい", "aiのせってい", "aiconfig", "ai", "config", "settings", "claude", "codex", "gemini", "mcp", "hooks", "skills"],
  common: true,
} as const satisfies ToolViewName;
