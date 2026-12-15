import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { evaluateLinkPolicy } from "./paths";
import { collectManagedKeys, findOverriddenKeys } from "./scanHelpers";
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

test("~/.agents・~/.config/agents 削除復元・深い glob・フォルダリンク除外・gitIgnoredDirs・Codex 管理者優先の判定", () => {
  const env = makeEnv();
  // ~/.agents/ のその他 & 削除済み復元、~/.config/agents/ の削除済み復元
  fs.mkdirSync(path.join(env.homeDir, ".agents"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".agents", "shared-note.txt"), "x");

  // 深い dir_glob（.github/instructions/**・.cursor/rules/**・~/.copilot/instructions/**・~/.gemini/config/agents/<名>/agent.md）
  fs.mkdirSync(path.join(env.workdir, ".github", "instructions", "nested"), { recursive: true });
  fs.writeFileSync(path.join(env.workdir, ".github", "instructions", "nested", "rule.instructions.md"), "# r");
  fs.mkdirSync(path.join(env.workdir, ".cursor", "rules", "sub"), { recursive: true });
  fs.writeFileSync(path.join(env.workdir, ".cursor", "rules", "sub", "style.mdc"), "# m");
  fs.mkdirSync(path.join(env.homeDir, ".copilot", "instructions", "team"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".copilot", "instructions", "team", "guide.instructions.md"), "# g");
  fs.mkdirSync(path.join(env.homeDir, ".gemini", "config", "agents", "helper"), { recursive: true });
  fs.writeFileSync(path.join(env.homeDir, ".gemini", "config", "agents", "helper", "agent.md"), "# a");
  fs.mkdirSync(path.join(env.homeDir, ".cursor"), { recursive: true });

  // フォルダへのシンボリックリンクはその他にファイル行として混ぜない
  const targetDir = path.join(env.workdir, "real-folder");
  fs.mkdirSync(targetDir, { recursive: true });
  fs.mkdirSync(path.join(env.workdir, ".claude"), { recursive: true });
  fs.symlinkSync(targetDir, path.join(env.workdir, ".claude", "dir-link"));

  // gitIgnoredDirs に含まれるフォルダの AGENTS.md は除外、通常フォルダのものは拾う
  fs.mkdirSync(path.join(env.workdir, "ignored-dir"), { recursive: true });
  fs.writeFileSync(path.join(env.workdir, "ignored-dir", "AGENTS.md"), "# ign");
  fs.mkdirSync(path.join(env.workdir, "docs"), { recursive: true });
  fs.writeFileSync(path.join(env.workdir, "docs", "AGENTS.md"), "# doc");

  const result = scanAiConfig(
    baseOpts(env, {
      installedProviders: { claude: true, codex: true, gemini: true, copilot: true, cursor: true },
      gitIgnoredDirs: new Set(["ignored-dir"]),
      deletedUserEntries: () => [
        { logicalPath: "~/.agents/old.txt", realPath: path.join(env.homeDir, ".agents", "old.txt"), isLink: false, linkTarget: null },
        {
          logicalPath: "~/.config/agents/old-global.md",
          realPath: path.join(env.homeDir, ".config", "agents", "old-global.md"),
          isLink: false,
          linkTarget: null,
        },
      ],
    }),
  );

  const codexUser = result.list.sections.find((s) => s.id === "codex")!.groups.find((g) => g.scope === "user")!;
  assert.ok(codexUser.other.some((e) => e.path === "~/.agents/shared-note.txt"));
  assert.ok(codexUser.deleted.some((e) => e.path === "~/.agents/old.txt"));

  const allSec = result.list.sections.find((s) => s.id === "all")!;
  assert.ok(allSec.groups[0]!.deleted.some((e) => e.path === "~/.config/agents/old-global.md"));

  const copilot = result.list.sections.find((s) => s.id === "copilot")!;
  assert.ok(copilot.groups.find((g) => g.scope === "project")!.known.some((e) => e.path === ".github/instructions/nested/rule.instructions.md"));
  assert.ok(copilot.groups.find((g) => g.scope === "user")!.known.some((e) => e.path === "~/.copilot/instructions/team/guide.instructions.md"));

  const cursorProj = result.list.sections.find((s) => s.id === "cursor")!.groups.find((g) => g.scope === "project")!;
  assert.ok(cursorProj.known.some((e) => e.path === ".cursor/rules/sub/style.mdc"));

  const geminiUser = result.list.sections.find((s) => s.id === "gemini")!.groups.find((g) => g.scope === "user")!;
  assert.ok(geminiUser.known.some((e) => e.path === "~/.gemini/config/agents/helper/agent.md"));

  const claudeProj = result.list.sections.find((s) => s.id === "claude")!.groups.find((g) => g.scope === "project")!;
  assert.equal(claudeProj.other.some((e) => e.path === ".claude/dir-link"), false);

  const codexProj = result.list.sections.find((s) => s.id === "codex")!.groups.find((g) => g.scope === "project")!;
  assert.equal(codexProj.known.some((e) => e.path === "ignored-dir/AGENTS.md"), false);
  assert.ok(codexProj.known.some((e) => e.path === "docs/AGENTS.md"));

  // Codex の managed_config.toml（初期値）はユーザーより弱いため、同キーがあっても管理者が優先に含めない（requirements.toml のみ対象）
  const managedRoot = path.join(env.root, "managed");
  fs.mkdirSync(path.join(managedRoot, "etc/codex"), { recursive: true });
  fs.writeFileSync(path.join(managedRoot, "etc/codex/managed_config.toml"), 'model = "default"\n');
  fs.writeFileSync(path.join(managedRoot, "etc/codex/requirements.toml"), 'approval_policy = "on-request"\n');
  const userCodexCfg = path.join(env.homeDir, ".codex", "config.toml");
  fs.mkdirSync(path.dirname(userCodexCfg), { recursive: true });
  fs.writeFileSync(userCodexCfg, 'model = "o3"\napproval_policy = "never"\n');
  const codexManaged = collectManagedKeys("codex", (p) => path.join(managedRoot, p.slice(1)));
  assert.deepEqual(findOverriddenKeys(userCodexCfg, "toml", codexManaged), ["approval_policy"]);
});
