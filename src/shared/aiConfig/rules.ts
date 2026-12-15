// AI ごとの設定ファイルの読み方の決まりの表・人が直さないものの表・シンボリックリンクで断る場所の表（純粋）
import type { ProviderId } from "@shared/settings/types";
import type { AiConfigEffect, AiConfigFormat, AiConfigScope } from "./types";

/** すべての AI 向けの全体の決まりのファイル（0098 で各 AI からリンクする先） */
export const GLOBAL_ALL_DIR = "~/.config/agents";
export const GLOBAL_ALL_FILE = "~/.config/agents/AGENTS.md";

/**
 * ホームの AI 専用置き場（欄を出す判定に使う。共用の ~/.agents・~/.config/agents は判定に使わない）。
 * CLI が入っていなくてもこのフォルダがあれば欄をたたんで出す
 */
export const PROVIDER_HOME_DIRS: Record<ProviderId, readonly string[]> = {
  claude: ["~/.claude"],
  codex: ["~/.codex"],
  gemini: ["~/.gemini"],
  copilot: ["~/.copilot"],
  cursor: ["~/.cursor"],
};

/** ユーザー設定の「その他・削除済み復元」を走査・照合する置き場（共用の ~/.agents も含む） */
export const PROVIDER_USER_WALK_DIRS: Record<ProviderId, readonly string[]> = {
  claude: ["~/.claude"],
  codex: ["~/.codex", "~/.agents"],
  gemini: ["~/.gemini"],
  copilot: ["~/.copilot", "~/.agents"],
  cursor: ["~/.cursor", "~/.agents"],
};

/** ホームの AI の置き場フォルダの全部（範囲判定・見張り・リンク判定に使う） */
export const ALL_HOME_AI_DIRS: readonly string[] = [
  "~/.claude",
  "~/.codex",
  "~/.gemini",
  "~/.copilot",
  "~/.cursor",
  "~/.config/agents",
  "~/.agents",
];

/** ホームの AI の置き場フォルダ以外の、表に載るすべてのプロジェクトの単独ファイル */
export const ALL_HOME_EXTRA_FILES: readonly string[] = [
  "~/.claude.json",
  "~/Library/Application Support/Code/User/settings.json",
  "~/Library/Application Support/Code/User/mcp.json",
  "~/Library/Application Support/Cursor/User/settings.json",
  "~/Library/Application Support/Cursor/User/keybindings.json",
];

/** プロジェクトの直下の置き場フォルダ（②「その他」に並べる対象。.github は表の場所だけで ② に入れない） */
export const PROJECT_AI_DIRS: Record<ProviderId, readonly string[]> = {
  claude: [".claude"],
  codex: [".codex", ".agents"],
  gemini: [".agents", ".gemini"],
  copilot: [".agents", ".claude"],
  cursor: [".cursor", ".agents", ".claude", ".codex"],
};

/** 管理者の範囲の置き場フォルダ（macOS） */
export const MANAGED_AI_DIRS: Partial<Record<ProviderId, string>> = {
  claude: "/Library/Application Support/ClaudeCode",
  codex: "/etc/codex",
  cursor: "/Library/Application Support/Cursor",
};

/** プロジェクト内のサブフォルダを探索して拾う指示の文書名 */
export const PROJECT_INSTRUCTION_FILENAMES = [
  "CLAUDE.md",
  "CLAUDE.local.md",
  "AGENTS.md",
  "AGENTS.override.md",
  "GEMINI.md",
] as const;

/** どの AI がどの指示の文書を読むか（サブフォルダの指示の文書を AI ごとの欄に振り分ける） */
export const INSTRUCTION_PROVIDERS: Record<(typeof PROJECT_INSTRUCTION_FILENAMES)[number], readonly ProviderId[]> = {
  "CLAUDE.md": ["claude", "copilot"],
  "CLAUDE.local.md": ["claude"],
  "AGENTS.md": ["claude", "codex", "gemini", "copilot", "cursor"],
  "AGENTS.override.md": ["codex"],
  "GEMINI.md": ["gemini", "copilot"],
};

/** 表の 1 エントリ定義 */
export interface AiConfigRule {
  provider: ProviderId;
  scope: AiConfigScope;
  /** 固定パス（ホームは ~/…、プロジェクトは相対、管理者は絶対）。glob 型のときは基準フォルダ */
  path: string;
  /** フォルダの中の決まった形を並べる場合（skills/<名>/SKILL.md、rules/*.md など） */
  kind: "file" | "dir_glob" | "skill_dir";
  /** dir_glob の拡張子フィルタ（例: ".md", ".rules", ".mdc", ".json"） */
  ext?: string;
  /** 役目の短い説明 */
  role: string;
  format: AiConfigFormat;
  /** CLI が自分で書き換えるため、保存時は変えたキーだけ最新に重ねる */
  mergeOnSave?: boolean;
  /** いつから効くか */
  effect: AiConfigEffect;
  /** dir_glob で下の階層もたどるか（.github/instructions や .cursor/rules 等） */
  recursive?: boolean;
  /** 管理者設定が下位の層を上書きするか（Codex managed_config.toml のように初期値のみのものは false） */
  overridesLowerScopes?: boolean;
  /** 未作成でも一覧に「作る」行を出すか（既定 true。管理者は常に false） */
  showWhenMissing?: boolean;
  /** フォルダごと作る行の案内名 */
  folderCreateLabel?: string;
}

/** 読み方の決まりの表（5 つの AI の公式文書と実物に基づく初めの中身） */
export const AI_CONFIG_RULES: readonly AiConfigRule[] = [
  // --- Claude Code ---
  { provider: "claude", scope: "managed", path: "/Library/Application Support/ClaudeCode/managed-settings.json", kind: "file", role: "管理の設定", format: "json", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "managed", path: "/Library/Application Support/ClaudeCode/managed-settings.d", kind: "dir_glob", ext: ".json", role: "管理の設定（分割）", format: "json", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "managed", path: "/Library/Application Support/ClaudeCode/managed-mcp.json", kind: "file", role: "管理の MCP", format: "json", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "managed", path: "/Library/Application Support/ClaudeCode/CLAUDE.md", kind: "file", role: "管理の指示", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },

  { provider: "claude", scope: "project", path: "CLAUDE.md", kind: "file", role: "指示", format: "markdown", effect: "new_chat_maybe" },
  { provider: "claude", scope: "project", path: ".claude/CLAUDE.md", kind: "file", role: "指示", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },
  { provider: "claude", scope: "project", path: "CLAUDE.local.md", kind: "file", role: "個人の指示", format: "markdown", effect: "new_chat_maybe" },
  { provider: "claude", scope: "project", path: "AGENTS.md", kind: "file", role: "指示（CLAUDE.md がないとき）", format: "markdown", effect: "new_chat_maybe" },
  { provider: "claude", scope: "project", path: ".claude/settings.json", kind: "file", role: "設定・権限・フック", format: "json", effect: "next_send" },
  { provider: "claude", scope: "project", path: ".claude/settings.local.json", kind: "file", role: "個人の設定・権限", format: "json", mergeOnSave: true, effect: "next_send" },
  { provider: "claude", scope: "project", path: ".mcp.json", kind: "file", role: "MCP", format: "json", effect: "next_send" },
  { provider: "claude", scope: "project", path: ".claude/rules", kind: "dir_glob", ext: ".md", role: "ルール", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },
  { provider: "claude", scope: "project", path: ".claude/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },
  { provider: "claude", scope: "project", path: ".claude/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "project", path: ".claude/commands", kind: "dir_glob", ext: ".md", role: "コマンド", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "project", path: ".claude/output-styles", kind: "dir_glob", ext: ".md", role: "出力スタイル", format: "markdown", effect: "next_send", showWhenMissing: false },

  { provider: "claude", scope: "user", path: "~/.claude/CLAUDE.md", kind: "file", role: "指示", format: "markdown", effect: "new_chat_maybe" },
  { provider: "claude", scope: "user", path: "~/.claude/settings.json", kind: "file", role: "設定・権限・フック", format: "json", effect: "next_send" },
  { provider: "claude", scope: "user", path: "~/.claude.json", kind: "file", role: "MCP・CLI の状態", format: "json", mergeOnSave: true, effect: "next_send" },
  { provider: "claude", scope: "user", path: "~/.claude/keybindings.json", kind: "file", role: "キーの割り当て", format: "json", effect: "default" },
  { provider: "claude", scope: "user", path: "~/.claude/rules", kind: "dir_glob", ext: ".md", role: "ルール", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },
  { provider: "claude", scope: "user", path: "~/.claude/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },
  { provider: "claude", scope: "user", path: "~/.claude/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "claude", scope: "user", path: "~/.claude/output-styles", kind: "dir_glob", ext: ".md", role: "出力スタイル", format: "markdown", effect: "next_send", showWhenMissing: false },

  // --- OpenAI Codex ---
  { provider: "codex", scope: "managed", path: "/etc/codex/requirements.toml", kind: "file", role: "管理の強制制約", format: "toml", effect: "next_send", showWhenMissing: false },
  { provider: "codex", scope: "managed", path: "/etc/codex/managed_config.toml", kind: "file", role: "管理の初期設定", format: "toml", effect: "next_send", overridesLowerScopes: false, showWhenMissing: false },
  { provider: "codex", scope: "managed", path: "/etc/codex/hooks.json", kind: "file", role: "管理のフック", format: "json", effect: "next_send", showWhenMissing: false },
  { provider: "codex", scope: "managed", path: "/etc/codex/skills", kind: "skill_dir", role: "管理のスキル", format: "markdown", effect: "next_send", showWhenMissing: false },

  { provider: "codex", scope: "project", path: "AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "new_chat_maybe" },
  { provider: "codex", scope: "project", path: "AGENTS.override.md", kind: "file", role: "指示（優先）", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },
  { provider: "codex", scope: "project", path: ".codex/config.toml", kind: "file", role: "設定・MCP", format: "toml", effect: "next_send" },
  { provider: "codex", scope: "project", path: ".codex/hooks.json", kind: "file", role: "フック", format: "json", effect: "next_send" },
  { provider: "codex", scope: "project", path: ".codex/rules", kind: "dir_glob", ext: ".rules", role: "コマンドのルール", format: "rules", effect: "next_send", showWhenMissing: false },
  { provider: "codex", scope: "project", path: ".agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },

  { provider: "codex", scope: "user", path: "~/.codex/AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "new_chat_maybe" },
  { provider: "codex", scope: "user", path: "~/.codex/AGENTS.override.md", kind: "file", role: "指示（優先）", format: "markdown", effect: "new_chat_maybe", showWhenMissing: false },
  { provider: "codex", scope: "user", path: "~/.codex/config.toml", kind: "file", role: "設定・MCP", format: "toml", effect: "next_send" },
  { provider: "codex", scope: "user", path: "~/.codex/hooks.json", kind: "file", role: "フック", format: "json", effect: "next_send" },
  { provider: "codex", scope: "user", path: "~/.codex/rules", kind: "dir_glob", ext: ".rules", role: "コマンドのルール", format: "rules", effect: "next_send", showWhenMissing: false },
  { provider: "codex", scope: "user", path: "~/.agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },
  { provider: "codex", scope: "user", path: "~/.codex/prompts", kind: "dir_glob", ext: ".md", role: "カスタムプロンプト", format: "markdown", effect: "next_send", showWhenMissing: false },

  // --- Google Antigravity (Gemini / agy) ---
  { provider: "gemini", scope: "project", path: "AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "next_send" },
  { provider: "gemini", scope: "project", path: "GEMINI.md", kind: "file", role: "指示", format: "markdown", effect: "next_send" },
  { provider: "gemini", scope: "project", path: ".agents/AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "project", path: ".agents/GEMINI.md", kind: "file", role: "指示", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "project", path: ".agents/mcp_config.json", kind: "file", role: "MCP", format: "json", effect: "next_send" },
  { provider: "gemini", scope: "project", path: ".agents/hooks.json", kind: "file", role: "フック", format: "json", effect: "next_send" },
  { provider: "gemini", scope: "project", path: ".agents/rules", kind: "dir_glob", ext: ".md", role: "ルール", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "project", path: ".agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },
  { provider: "gemini", scope: "project", path: ".agents/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "project", path: ".gemini/config.json", kind: "file", role: "個人用の設定", format: "json", effect: "next_send", showWhenMissing: false },

  { provider: "gemini", scope: "user", path: "~/.gemini/GEMINI.md", kind: "file", role: "指示", format: "markdown", effect: "next_send" },
  { provider: "gemini", scope: "user", path: "~/.gemini/AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/GEMINI.md", kind: "file", role: "指示", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/antigravity-cli/settings.json", kind: "file", role: "agy の設定・権限", format: "json", mergeOnSave: true, effect: "next_send" },
  { provider: "gemini", scope: "user", path: "~/.gemini/antigravity-cli/keybindings.json", kind: "file", role: "キーの割り当て", format: "json", effect: "default", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/mcp_config.json", kind: "file", role: "MCP", format: "json", effect: "next_send" },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/hooks.json", kind: "file", role: "フック", format: "json", effect: "next_send" },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/rules", kind: "dir_glob", ext: ".md", role: "ルール", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "next_send", folderCreateLabel: "スキルを作る" },
  { provider: "gemini", scope: "user", path: "~/.gemini/antigravity-cli/skills", kind: "skill_dir", role: "CLI のスキル", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/skills", kind: "skill_dir", role: "CLI のスキル", format: "markdown", effect: "next_send", showWhenMissing: false },
  { provider: "gemini", scope: "user", path: "~/.gemini/config/agents", kind: "dir_glob", ext: ".md", recursive: true, role: "サブエージェント", format: "markdown", effect: "next_send", showWhenMissing: false },

  // --- GitHub Copilot ---
  { provider: "copilot", scope: "project", path: ".github/copilot-instructions.md", kind: "file", role: "指示", format: "markdown", effect: "default" },
  { provider: "copilot", scope: "project", path: ".github/instructions", kind: "dir_glob", ext: ".instructions.md", recursive: true, role: "指示（条件付き）", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: "AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "default" },
  { provider: "copilot", scope: "project", path: "CLAUDE.md", kind: "file", role: "指示", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: "GEMINI.md", kind: "file", role: "指示", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".github/copilot/settings.json", kind: "file", role: "設定", format: "jsonc", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".github/copilot/settings.local.json", kind: "file", role: "個人の設定", format: "jsonc", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".mcp.json", kind: "file", role: "MCP", format: "json", effect: "default" },
  { provider: "copilot", scope: "project", path: ".github/mcp.json", kind: "file", role: "MCP", format: "json", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".vscode/mcp.json", kind: "file", role: "VS Code の MCP", format: "json", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".github/prompts", kind: "dir_glob", ext: ".prompt.md", role: "プロンプト", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".github/agents", kind: "dir_glob", ext: ".agent.md", role: "エージェント", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".github/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "project", path: ".claude/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },

  { provider: "copilot", scope: "user", path: "~/.copilot/settings.json", kind: "file", role: "CLI の設定", format: "jsonc", effect: "default" },
  { provider: "copilot", scope: "user", path: "~/.copilot/config.json", kind: "file", role: "CLI の状態（trustedFolders）", format: "json", mergeOnSave: true, effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/.copilot/mcp-config.json", kind: "file", role: "MCP", format: "json", effect: "default" },
  { provider: "copilot", scope: "user", path: "~/.copilot/copilot-instructions.md", kind: "file", role: "指示", format: "markdown", effect: "default" },
  { provider: "copilot", scope: "user", path: "~/.copilot/instructions", kind: "dir_glob", ext: ".instructions.md", recursive: true, role: "指示（条件付き）", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/.copilot/agents", kind: "dir_glob", ext: ".agent.md", role: "エージェント", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/.copilot/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/.agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/Library/Application Support/Code/User/settings.json", kind: "file", role: "VS Code の設定", format: "jsonc", effect: "default", showWhenMissing: false },
  { provider: "copilot", scope: "user", path: "~/Library/Application Support/Code/User/mcp.json", kind: "file", role: "VS Code の MCP", format: "jsonc", effect: "default", showWhenMissing: false },

  // --- Cursor ---
  { provider: "cursor", scope: "managed", path: "/Library/Application Support/Cursor/hooks.json", kind: "file", role: "管理のフック", format: "json", effect: "default", showWhenMissing: false },

  { provider: "cursor", scope: "project", path: "AGENTS.md", kind: "file", role: "指示", format: "markdown", effect: "default" },
  { provider: "cursor", scope: "project", path: ".cursor/cli.json", kind: "file", role: "CLI の権限", format: "json", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "project", path: ".cursor/mcp.json", kind: "file", role: "MCP", format: "json", effect: "default" },
  { provider: "cursor", scope: "project", path: ".cursor/hooks.json", kind: "file", role: "フック", format: "json", effect: "default" },
  { provider: "cursor", scope: "project", path: ".cursor/rules", kind: "dir_glob", ext: ".mdc", recursive: true, role: "ルール", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "project", path: ".cursor/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", folderCreateLabel: "スキルを作る" },
  { provider: "cursor", scope: "project", path: ".cursor/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "project", path: ".agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "project", path: ".claude/skills", kind: "skill_dir", role: "スキル（互換）", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "project", path: ".claude/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント（互換）", format: "markdown", effect: "default", showWhenMissing: false },

  { provider: "cursor", scope: "user", path: "~/.cursor/cli-config.json", kind: "file", role: "CLI の設定・権限", format: "json", mergeOnSave: true, effect: "default" },
  { provider: "cursor", scope: "user", path: "~/.cursor/mcp.json", kind: "file", role: "MCP", format: "json", effect: "default" },
  { provider: "cursor", scope: "user", path: "~/.cursor/hooks.json", kind: "file", role: "フック", format: "json", effect: "default" },
  { provider: "cursor", scope: "user", path: "~/.cursor/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", folderCreateLabel: "スキルを作る" },
  { provider: "cursor", scope: "user", path: "~/.cursor/agents", kind: "dir_glob", ext: ".md", role: "サブエージェント", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "user", path: "~/.agents/skills", kind: "skill_dir", role: "スキル", format: "markdown", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "user", path: "~/Library/Application Support/Cursor/User/settings.json", kind: "file", role: "エディタの設定", format: "jsonc", effect: "default", showWhenMissing: false },
  { provider: "cursor", scope: "user", path: "~/Library/Application Support/Cursor/User/keybindings.json", kind: "file", role: "キーの割り当て", format: "jsonc", effect: "default", showWhenMissing: false },
];

export { DENIED_LINK_HOME_PATHS, SKIP_PROJECT_SUBPATHS, emptyContentFor, inferFormat, isUnmanagedName } from "./unmanaged";
