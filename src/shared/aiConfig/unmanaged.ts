// 人が直さないもの（記録・キャッシュ・ログ・ログインの証明）と、シンボリックリンクで断る場所の表（純粋）
import type { AiConfigFormat } from "./types";

/**
 * 人が直さないもの（会話の記録・キャッシュ・ログ・DB）とログインの証明。
 * 一覧ではたたんで名前だけ出し、開かない・消さない。リンクの実体がここに当たっても断る
 */
const UNMANAGED_NAMES: Record<string, readonly string[]> = {
  "~/.claude": [
    "projects", "history.jsonl", "file-history", "todos", "tasks", "plans", "sessions", "session-env",
    "shell-snapshots", "statsig", "telemetry", "cache", "stats-cache.json", "debug", "backups", "ide",
    "state", "plugins", "daemon", "seed-admin", "bridge-spawn", "ssh", ".anthropic", ".cc-writes",
    "child-logs", ".credentials.json", "chrome", ".last-cleanup",
  ],
  "~/.claude/skills": ["synced"],
  ".claude": [".cc-writes"],
  "~/.codex": [
    "auth.json", ".codex-global-state.json", "sessions", "history.jsonl", "transcription-history.jsonl",
    "dictation-history", "memories", "log", "cache", "models_cache.json", "shell_snapshots", "sqlite",
    "ipc", "tmp", "version.json", "installation_id", "vendor_imports", "ambient-suggestions",
    "node_repl", "pets", "rollout-migrations", "thread-writer-locks",
    ".tmp", "computer-use", ".personality_migration", ".sandbox_migration",
  ],
  "~/.codex/plugins": ["cache"],
  "~/.gemini": [
    "antigravity", "antigravity-ide", "antigravity-backup", "antigravity-oauth-token", "mcp_oauth_tokens.json", ".migrated",
    "tmp", "bin", "state.json",
  ],
  "~/.gemini/antigravity-cli": [
    "brain", "conversations", "implicit", "annotations", "code_tracker", "context_state",
    "conversation_summaries.db", "log", "cli.log", "crashes", "daemon", "presence",
    "persistent_terminals", "cache", "bin", "lib", "builtin", "playground", "plugin_data",
    "sidecar_data", "installation_id", "antigravity-oauth-token", "mcp_oauth_tokens.json", "mcp",
  ],
  "~/.gemini/config": ["projects", "node_modules", "sidecars", ".migrated"],
  "~/.copilot": ["session-state", "logs", "installed-plugins", "permissions-config.json"],
  "~/.cursor": [
    "agent-cli-state.json", "ide_state.json", "statsig-cache.json", "ai-tracking", "projects",
    "extensions", "plugins", "computer-use-sidecar", "skills-cursor",
  ],
};

/** 置き場の中で常に無視するプロジェクト内の場所（サブエージェントのワークツリーなど） */
export const SKIP_PROJECT_SUBPATHS = new Set([".claude/worktrees"]);

/** 名前パターンで「人が直さないもの」とみなす判定 */
export function isUnmanagedName(dirKey: string, name: string): boolean {
  if (name === ".git" || name === "node_modules") return true;
  const exact = UNMANAGED_NAMES[dirKey];
  if (exact?.includes(name)) return true;
  if (name.endsWith(".sqlite") || name.endsWith(".sqlite-wal") || name.endsWith(".sqlite-shm")) return true;
  if (name.endsWith(".db") || name.endsWith(".db-wal") || name.endsWith(".db-shm")) return true;
  if (name.endsWith(".lock") || name.endsWith(".bak") || name.includes(".bak.")) return true;
  if (name.endsWith(".pb") || name.endsWith(".pbtxt")) return true;
  if (name.endsWith(".tmp") || name.includes(".pb.")) return true;
  if (name === ".DS_Store") return true;
  return false;
}

/**
 * シンボリックリンクの実体がここに入っていれば開く・作るを断る場所（ホームからの相対。Kickoff の保存先は実行時に dataDir も加える）。
 * ログインの証明や秘密鍵が、リンク経由で画面へ出ないようにする
 */
export const DENIED_LINK_HOME_PATHS: readonly string[] = [
  ".ssh",
  ".aws",
  ".config/gcloud",
  ".azure",
  ".okta",
  ".vault-token",
  ".terraform.d",
  ".gnupg",
  ".config/gh",
  ".netrc",
  ".npmrc",
  ".docker/config.json",
  ".git-credentials",
  "Library/Application Support/Kickoff",
  "Library/Application Support/Kickoff Dev",
];

/** 拡張子からファイル形式を推測する（表にない「その他」のファイル用） */
export function inferFormat(filePath: string): AiConfigFormat {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".jsonc")) return "jsonc";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".toml")) return "toml";
  if (lower.endsWith(".md") || lower.endsWith(".mdc")) return "markdown";
  if (lower.endsWith(".rules")) return "rules";
  if (lower.endsWith(".sh") || lower.endsWith(".bash") || lower.endsWith(".zsh")) return "shell";
  return "text";
}

/** 空で作るときの初期の中身（JSON・JSONC だけ {}、Markdown・TOML・その他は 0 バイト） */
export function emptyContentFor(format: AiConfigFormat): string {
  return format === "json" || format === "jsonc" ? "{}\n" : "";
}
