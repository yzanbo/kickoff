import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { evaluateLinkPolicy } from "./paths";
import { resolveRequestedConfig, scanAiConfig, type ScanOptions } from "./scan";

function makeEnv() {
  const root = tempDir({ real: true });
  const homeDir = path.join(root, "home");
  const workdir = path.join(root, "repo");
  const dataDir = path.join(root, "kickoff-data");
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(workdir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  return { root, homeDir, workdir, dataDir };
}

function baseOpts(env: ReturnType<typeof makeEnv>, over: Partial<ScanOptions> = {}): ScanOptions {
  return {
    homeDir: env.homeDir,
    workdir: env.workdir,
    worktree: null,
    isCommon: false,
    dataDir: env.dataDir,
    installedProviders: { claude: true, codex: true, gemini: true, copilot: false, cursor: false },
    trustState: "trusted",
    busyChats: 0,
    hasSnapshot: () => false,
    deletedUserEntries: () => [],
    rememberedLink: () => null,
    ...over,
  };
}

test("一覧の組み立て: ①表にあるもの・②その他・③たたむもの・出す AI の判定（CLI なし置き場ありはたたむ）", () => {
  const env = makeEnv();
  fs.mkdirSync(path.join(env.homeDir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".claude", "settings.json"), '{"model":"opus"}');
  fs.writeFileSync(path.join(env.homeDir, ".claude", "custom-extra.txt"), "extra");
  fs.writeFileSync(path.join(env.homeDir, ".claude", ".credentials.json"), "secret");
  fs.mkdirSync(path.join(env.homeDir, ".claude", "projects"), { recursive: true });
  fs.mkdirSync(path.join(env.homeDir, ".cursor"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".cursor", "mcp.json"), "{}");

  const result = scanAiConfig(baseOpts(env));
  const ids = result.list.sections.map((s) => s.id);
  assert.deepEqual(ids, ["claude", "codex", "gemini", "cursor"], "CLI なしの copilot は置き場もないので出ない、cursor は置き場があるので出る");
  const cursor = result.list.sections.find((s) => s.id === "cursor")!;
  assert.equal(cursor.collapsed, true);

  const claudeUser = result.list.sections.find((s) => s.id === "claude")!.groups.find((g) => g.scope === "user")!;
  assert.ok(claudeUser.known.some((e) => e.path === "~/.claude/settings.json" && e.exists));
  assert.ok(claudeUser.other.some((e) => e.path === "~/.claude/custom-extra.txt"));
  assert.ok(claudeUser.unmanaged.some((e) => e.display_path === "~/.claude/.credentials.json"));
  assert.ok(claudeUser.unmanaged.some((e) => e.display_path === "~/.claude/projects"));
  // ③ は受け付け一覧に入らない
  assert.equal(resolveRequestedConfig(result, "~/.claude/.credentials.json", { homeDir: env.homeDir, workdir: env.workdir, dataDir: env.dataDir }), null);
});

test("すべての AI の欄とリンク逆引き・共用バッジ・CLAUDE.md 優先の知らせ", () => {
  const env = makeEnv();
  fs.mkdirSync(path.join(env.homeDir, ".config", "agents"), { recursive: true });
  const globalFile = path.join(env.homeDir, ".config", "agents", "AGENTS.md");
  fs.writeFileSync(globalFile, "# global");
  fs.mkdirSync(path.join(env.homeDir, ".claude"), { recursive: true });
  fs.symlinkSync(globalFile, path.join(env.homeDir, ".claude", "CLAUDE.md"));
  fs.writeFileSync(path.join(env.workdir, "CLAUDE.md"), "# claude");
  fs.writeFileSync(path.join(env.workdir, "AGENTS.md"), "# agents");

  const result = scanAiConfig(baseOpts(env));
  const allSec = result.list.sections[0]!;
  assert.equal(allSec.id, "all");
  const allEntry = allSec.groups[0]!.known.find((e) => e.path === "~/.config/agents/AGENTS.md")!;
  assert.deepEqual(allEntry.shared_with, ["claude"]);

  const claudeProj = result.list.sections.find((s) => s.id === "claude")!.groups.find((g) => g.scope === "project")!;
  const agentsInClaude = claudeProj.known.find((e) => e.path === "AGENTS.md")!;
  assert.equal(agentsInClaude.unread, true);
  assert.ok(agentsInClaude.shared_with.includes("codex"));
});

test("シンボリックリンクの範囲と断る場所: dotfiles は user として許可、.ssh・Kickoff 保存先・作業場所外のプロジェクトリンクは断る", () => {
  const env = makeEnv();
  const dotfiles = path.join(env.homeDir, "dotfiles", "settings.json");
  fs.mkdirSync(path.dirname(dotfiles), { recursive: true });
  fs.writeFileSync(dotfiles, "{}");
  fs.mkdirSync(path.join(env.homeDir, ".claude"), { recursive: true });
  const homeLink = path.join(env.homeDir, ".claude", "settings.json");
  fs.symlinkSync(dotfiles, homeLink);

  const pathEnv = { homeDir: env.homeDir, workdir: env.workdir, dataDir: env.dataDir };
  const p1 = evaluateLinkPolicy(homeLink, "user", pathEnv);
  assert.equal(p1.allowed, true);
  assert.equal(p1.effectiveScope, "user");

  // ~/.ssh を指すリンクは断る
  fs.mkdirSync(path.join(env.homeDir, ".ssh"), { recursive: true });
  const sshKey = path.join(env.homeDir, ".ssh", "id_ed25519");
  fs.writeFileSync(sshKey, "private");
  fs.mkdirSync(path.join(env.workdir, ".claude"), { recursive: true });
  const badSsh = path.join(env.workdir, ".claude", "ssh-link.json");
  fs.symlinkSync(sshKey, badSsh);
  assert.equal(evaluateLinkPolicy(badSsh, "project", pathEnv).allowed, false);

  // Kickoff の保存先を指すリンクも断る
  const dbFile = path.join(env.dataDir, "kickoff.db");
  fs.writeFileSync(dbFile, "db");
  const badData = path.join(env.homeDir, ".claude", "data-link.json");
  fs.symlinkSync(dbFile, badData);
  assert.equal(evaluateLinkPolicy(badData, "user", pathEnv).allowed, false);

  // プロジェクト内のリンクが作業場所とホームの AI の置き場の外（~/notes 等）を指すときは断る
  const outside = path.join(env.homeDir, "notes", "memo.md");
  fs.mkdirSync(path.dirname(outside), { recursive: true });
  fs.writeFileSync(outside, "note");
  const badOutside = path.join(env.workdir, ".claude", "outside.md");
  fs.symlinkSync(outside, badOutside);
  assert.equal(evaluateLinkPolicy(badOutside, "project", pathEnv).allowed, false);
});

test("ホームフォルダをプロジェクトにしたとき: ホームの AI の置き場は「すべてのプロジェクト」にだけ出す", () => {
  const env = makeEnv();
  fs.mkdirSync(path.join(env.homeDir, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".claude", "settings.json"), "{}");

  const result = scanAiConfig(baseOpts(env, { workdir: env.homeDir }));
  const claude = result.list.sections.find((s) => s.id === "claude")!;
  const projGroup = claude.groups.find((g) => g.scope === "project")!;
  const userGroup = claude.groups.find((g) => g.scope === "user")!;
  assert.ok(!projGroup.known.some((e) => e.path === ".claude/settings.json"));
  assert.ok(userGroup.known.some((e) => e.path === "~/.claude/settings.json" && e.exists));
});

test("置き場内の .git・node_modules・*.db-wal・mcp/・.tmp/ はその他に出ず除外される", () => {
  const env = makeEnv();
  fs.mkdirSync(path.join(env.homeDir, ".config", "agents", ".git", "objects"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".config", "agents", ".git", "HEAD"), "ref: refs/heads/main");
  fs.writeFileSync(path.join(env.homeDir, ".config", "agents", "AGENTS.md"), "# all");
  fs.mkdirSync(path.join(env.homeDir, ".claude", "mcp-servers", "demo", "node_modules", "pkg"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".claude", "mcp-servers", "demo", "node_modules", "pkg", "index.js"), "");
  fs.mkdirSync(path.join(env.homeDir, ".gemini", "antigravity-cli", "mcp", "srv"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".gemini", "antigravity-cli", "mcp", "srv", "tool.json"), "{}");
  fs.writeFileSync(path.join(env.homeDir, ".gemini", "antigravity-cli", "conversation_summaries.db-wal"), "wal");
  fs.writeFileSync(path.join(env.homeDir, ".gemini", "antigravity-cli", "jetbox_summaries_proto.pb.1234.tmp"), "x");
  fs.mkdirSync(path.join(env.homeDir, ".codex", ".tmp"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".codex", ".tmp", "temp.txt"), "x");

  const result = scanAiConfig(baseOpts(env));
  const allOther = result.list.sections.find((s) => s.id === "all")!.groups[0]!.other;
  assert.equal(allOther.some((e) => e.path.includes(".git")), false);
  const claudeOther = result.list.sections.find((s) => s.id === "claude")!.groups.find((g) => g.scope === "user")!.other;
  assert.equal(claudeOther.some((e) => e.path.includes("node_modules")), false);
  const geminiUser = result.list.sections.find((s) => s.id === "gemini")!.groups.find((g) => g.scope === "user")!;
  assert.equal(geminiUser.other.some((e) => e.path.includes("/mcp/") || e.path.endsWith(".db-wal") || e.path.endsWith(".tmp")), false);
  const codexUser = result.list.sections.find((s) => s.id === "codex")!.groups.find((g) => g.scope === "user")!;
  assert.equal(codexUser.other.some((e) => e.path.includes("/.tmp/")), false);
  assert.ok(codexUser.unmanaged.some((e) => e.display_path === "~/.codex/.tmp"));
});

test("深い階層の ③（*.lock・.git・*.sqlite・skills/synced・worktrees）を指すリンクも断る", () => {
  const env = makeEnv();
  const pathEnv = { homeDir: env.homeDir, workdir: env.workdir, dataDir: env.dataDir };

  const lockFile = path.join(env.homeDir, ".copilot", "ide", "app.lock");
  const gitCfg = path.join(env.homeDir, ".claude", "sub", ".git", "config");
  const sqlite = path.join(env.homeDir, ".codex", "sub", "data.sqlite");
  const synced = path.join(env.homeDir, ".claude", "skills", "synced", "s.md");
  const wtFile = path.join(env.workdir, ".claude", "worktrees", "wt1", "settings.json");
  for (const p of [lockFile, gitCfg, sqlite, synced, wtFile]) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "x");
  }

  fs.mkdirSync(path.join(env.workdir, ".claude"), { recursive: true });
  const linkTargets = [
    ["l1.json", lockFile],
    ["l2.json", gitCfg],
    ["l3.json", sqlite],
    ["l4.md", synced],
    ["l5.json", wtFile],
  ] as const;
  for (const [name, target] of linkTargets) {
    const lp = path.join(env.workdir, ".claude", name);
    fs.symlinkSync(target, lp);
    assert.equal(evaluateLinkPolicy(lp, "project", pathEnv).allowed, false, `${name} should be denied`);
  }
});
