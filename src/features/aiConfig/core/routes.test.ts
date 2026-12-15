// API と見張り・AI のツールのテスト: AI の設定（一覧・読む・書く・作る・消す・写しと復元・重ね合わせ・リンク・断るパス・SSE・open_ai_config）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { setup, until, watchTools } from "@/app/core/testing/testServer";
import { sendAndWait } from "@/features/chat/core/testing";

test("読む・書く・作る・消す: 外のパス・表にないパス・③・断るリンク先を 400 で断る", async () => {
  const ctx = setup({ features: ["aiConfig", "files"] });
  const { api, project, aiConfigFake, k } = ctx;
  const home = aiConfigFake.homeDir;
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", ".credentials.json"), "secret");
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
  fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "private");
  fs.symlinkSync(path.join(home, ".ssh", "id_rsa"), path.join(home, ".claude", "bad-link.json"));
  fs.mkdirSync(path.join(project.repo_path, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(k.paths.dataDir, "secret.db"), "db");
  fs.symlinkSync(path.join(k.paths.dataDir, "secret.db"), path.join(project.repo_path, ".claude", "kickoff-link.json"));
  fs.writeFileSync(path.join(project.repo_path, "README.md"), "readme");

  const params = { projectId: project.id };
  // 表にない作業場所のファイル・外のパス・③・断るリンク先はどれも 400
  assert.equal((await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "README.md" } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "/etc/passwd" } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/.credentials.json" } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/bad-link.json" } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: ".claude/kickoff-link.json" } })).status, 400);
});

test("作る・保存・写しと戻す・すべてのプロジェクトの削除は写しへ、このプロジェクトの削除はゴミ箱へ", async () => {
  const ctx = setup({ features: ["aiConfig", "files"] });
  const { api, project, aiConfigFake } = ctx;
  const params = { projectId: project.id };

  // JSON は {} で作成、Markdown は 0 バイトで作成
  const cJson = await api("POST /api/projects/:projectId/ai-config/create", { params, body: { path: "~/.claude/settings.json" } });
  assert.equal(cJson.status, 201);
  const f1 = await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/settings.json" } });
  assert.equal(f1.status, 200);
  assert.equal(f1.body.content, "{}\n");
  assert.equal(f1.body.mask_secrets, true);

  // 保存すると前の中身の写し（初めの中身）が残る
  const s1 = await api("PUT /api/projects/:projectId/ai-config/file", {
    params,
    body: { path: "~/.claude/settings.json", content: '{"model":"opus"}\n', base_hash: f1.body.hash },
  });
  assert.equal(s1.status, 200);
  const snaps = await api("GET /api/projects/:projectId/ai-config/snapshots", { params, query: { path: "~/.claude/settings.json" } });
  assert.equal(snaps.body.snapshots.length, 1);
  assert.equal(snaps.body.snapshots[0]!.initial, true);

  // すべてのプロジェクトの分を削除 → 写しへ入り、ゴミ箱には入らず、戻せる
  const delUser = await api("DELETE /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/settings.json" } });
  assert.equal(delUser.status, 200);
  assert.equal(delUser.body.kind, "snapshot");
  assert.equal(fs.existsSync(path.join(aiConfigFake.homeDir, ".claude", "settings.json")), false);

  const restored = await api("POST /api/projects/:projectId/ai-config/restore", {
    params,
    body: { path: "~/.claude/settings.json", id: delUser.body.snapshot_id! },
  });
  assert.equal(restored.status, 200);
  assert.equal(fs.readFileSync(path.join(aiConfigFake.homeDir, ".claude", "settings.json"), "utf8"), '{"model":"opus"}\n');

  // このプロジェクトの分を作って削除 → ゴミ箱へ
  const cProj = await api("POST /api/projects/:projectId/ai-config/create", { params, body: { path: "CLAUDE.md" } });
  assert.equal(cProj.status, 201);
  assert.equal(fs.readFileSync(path.join(project.repo_path, "CLAUDE.md"), "utf8"), "");
  const delProj = await api("DELETE /api/projects/:projectId/ai-config/file", { params, query: { path: "CLAUDE.md" } });
  assert.equal(delProj.status, 200);
  assert.equal(delProj.body.kind, "trash");
  assert.ok(delProj.body.trash_id);
});

test("D18 重ね合わせとスキルフォルダ作成・リンクの削除と作り直し", async () => {
  const ctx = setup({ features: ["aiConfig", "files"] });
  const { api, project, aiConfigFake } = ctx;
  const home = aiConfigFake.homeDir;
  const params = { projectId: project.id };

  // ~/.claude.json を CLI が別キーで書き換えたあと、利用者が mcpServers を保存すると重ね合わせて成功
  const claudeJson = path.join(home, ".claude.json");
  const initial = JSON.stringify({ numStartups: 1, mcpServers: {} }, null, 2);
  fs.writeFileSync(claudeJson, initial);
  const opened = await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude.json" } });
  assert.equal(opened.body.merge_on_save, true);
  // 外から CLI が numStartups を更新
  fs.writeFileSync(claudeJson, JSON.stringify({ numStartups: 2, mcpServers: {} }, null, 2));
  const saved = await api("PUT /api/projects/:projectId/ai-config/file", {
    params,
    body: {
      path: "~/.claude.json",
      content: JSON.stringify({ numStartups: 1, mcpServers: { demo: { command: "node" } } }, null, 2),
      base_hash: opened.body.hash,
      base_content: opened.body.content,
    },
  });
  assert.equal(saved.status, 200);
  const merged = JSON.parse(fs.readFileSync(claudeJson, "utf8"));
  assert.equal(merged.numStartups, 2);
  assert.deepEqual(merged.mcpServers, { demo: { command: "node" } });

  // スキルフォルダ作成（0 バイトで作成され、空のスキルとして開かれる）
  const skill = await api("POST /api/projects/:projectId/ai-config/create", {
    params,
    body: { path: ".claude/skills", folder_name: "my-skill" },
  });
  assert.equal(skill.status, 201);
  assert.equal(skill.body.path, ".claude/skills/my-skill/SKILL.md");
  const skillFile = await api("GET /api/projects/:projectId/ai-config/file", { params, query: { path: ".claude/skills/my-skill/SKILL.md" } });
  assert.equal(skillFile.body.is_empty_skill, true);

  // リンクを削除するとリンクだけ消え実体は残り、「作る」で元の行き先へリンクを作り直せる
  fs.mkdirSync(path.join(home, ".config", "agents"), { recursive: true });
  const target = path.join(home, ".config", "agents", "AGENTS.md");
  fs.writeFileSync(target, "# shared");
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  const link = path.join(home, ".claude", "CLAUDE.md");
  fs.symlinkSync(target, link);

  const delLink = await api("DELETE /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/CLAUDE.md" } });
  assert.equal(delLink.status, 200);
  assert.equal(delLink.body.kind, "symlink");
  assert.equal(fs.existsSync(target), true, "実体は残る");
  assert.equal(fs.existsSync(link), false, "リンクは消える");

  const recreate = await api("POST /api/projects/:projectId/ai-config/create", { params, body: { path: "~/.claude/CLAUDE.md" } });
  assert.equal(recreate.status, 201);
  assert.equal(recreate.body.created_link, true);
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
});

test("見張りの SSE（ai_config_changed）と AI のツール open_ai_config", async () => {
  const ctx = setup({ features: ["aiConfig", "files"] });
  const { api, bus, project, aiConfigFake } = ctx;
  const home = aiConfigFake.homeDir;
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), '{"a":1}');
  fs.mkdirSync(path.join(project.repo_path, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, ".claude", "settings.json"), '{"p":1}');

  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));

  // 一覧取得で見張りを開始
  const listed = await api("GET /api/projects/:projectId/ai-config/list", { params: { projectId: project.id } });
  assert.equal(listed.status, 200);

  // 外からの書き換えで ai_config_changed が届く（ユーザー・プロジェクトともに接頭辞付き相対パスで届く）
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), '{"a":2}');
  await until(() => events.some((e) => e.type === "ai_config_changed" && e.scope === "user" && e.path === "~/.claude/settings.json"));
  fs.writeFileSync(path.join(project.repo_path, ".claude", "settings.json"), '{"p":2}');
  await until(() => events.some((e) => e.type === "ai_config_changed" && e.scope === "project" && e.path === ".claude/settings.json"));

  // 初回 list 後に新しく作られた .codex や ~/.cursor は、次の list() で見張りが始まる
  fs.mkdirSync(path.join(project.repo_path, ".codex"), { recursive: true });
  fs.mkdirSync(path.join(home, ".cursor"), { recursive: true });
  await api("GET /api/projects/:projectId/ai-config/list", { params: { projectId: project.id } });
  events.length = 0;
  fs.writeFileSync(path.join(project.repo_path, ".codex", "config.toml"), 'model = "gpt-5"\n');
  fs.writeFileSync(path.join(home, ".cursor", "mcp.json"), '{"mcpServers":{}}');
  await until(() => events.some((e) => e.type === "ai_config_changed" && e.path === ".codex/config.toml"));
  await until(() => events.some((e) => e.type === "ai_config_changed" && e.path === "~/.cursor/mcp.json"));

  // ③（人が直さないログ・DB WAL 等）の書き換えでは ai_config_changed が鳴らない
  events.length = 0;
  fs.mkdirSync(path.join(home, ".gemini", "antigravity-cli"), { recursive: true });
  fs.writeFileSync(path.join(home, ".gemini", "antigravity-cli", "cli.log"), "log line\n");
  fs.writeFileSync(path.join(home, ".gemini", "antigravity-cli", "conversation_summaries.db-wal"), "wal");
  fs.writeFileSync(path.join(home, ".claude", "settings.json"), '{"a":3}');
  await until(() => events.some((e) => e.type === "ai_config_changed" && e.path === "~/.claude/settings.json"));
  assert.equal(
    events.some((e) => e.type === "ai_config_changed" && (e.path === null || e.path.includes("cli.log") || e.path.includes(".db-wal"))),
    false,
  );

  // プロジェクトを信頼済みにしてチャットを実行し、AI のツール open_ai_config で open_view（tool_view / ai_config_file）が流れることを確かめる
  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [] } });
  const tools = watchTools(ctx, ctx.mcpTools);
  await sendAndWait(ctx, { projectId: project.id, text: "設定を開いて" });
  const res = await tools.call("open_ai_config", { path: "~/.claude/settings.json", line: 1 });
  assert.ok(res.includes("~/.claude/settings.json"));
  const opened = events.find((e) => e.type === "open_view" && e.request.kind === "tool_view" && e.request.item?.kind === "ai_config_file");
  assert.ok(opened);

  // 保護されたファイル・未作成の既知ファイルはエラーで断る
  fs.writeFileSync(path.join(home, ".claude", ".credentials.json"), "secret");
  await assert.rejects(() => tools.call("open_ai_config", { path: "~/.claude/.credentials.json" }));
  await assert.rejects(() => tools.call("open_ai_config", { path: ".codex/hooks.json" }));
});

test("写し境界・id 照合・1MB 超削除拒否・ファイルタブ保存前フックの抜け対策", async () => {
  const ctx = setup({ features: ["aiConfig", "files"] });
  const { api, project, aiConfigFake, k } = ctx;
  const home = aiConfigFake.homeDir;
  const params = { projectId: project.id };

  // 一覧外・未保持パスの写し取得・復元を 400 で断る
  fs.writeFileSync(path.join(project.repo_path, "README.md"), "readme");
  fs.mkdirSync(path.join(home, "Desktop"), { recursive: true });
  fs.writeFileSync(path.join(home, "Desktop", "memo.json"), "{}");
  assert.equal((await api("GET /api/projects/:projectId/ai-config/snapshots", { params, query: { path: "README.md" } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/ai-config/snapshots", { params, query: { path: "~/Desktop/memo.json" } })).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/ai-config/restore", { params, body: { path: "~/Desktop/memo.json", id: "snap-1" } })).status, 400);

  // 不正な snapshot id（../ 等）で復元しようとしたら 404 で断る
  await api("POST /api/projects/:projectId/ai-config/create", { params, body: { path: "~/.claude/settings.json" } });
  const badRestore = await api("POST /api/projects/:projectId/ai-config/restore", {
    params,
    body: { path: "~/.claude/settings.json", id: "../../evil" },
  });
  assert.equal(badRestore.status, 404);

  // 1MB を超えるユーザー設定ファイルは画面（API）から削除させない
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", "huge.json"), "a".repeat(1024 * 1024 + 10));
  assert.equal((await api("DELETE /api/projects/:projectId/ai-config/file", { params, query: { path: "~/.claude/huge.json" } })).status, 400);

  // プロジェクト内の記憶リンクを作り直すと scope: "project" を返す
  fs.mkdirSync(path.join(project.repo_path, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, "AGENTS.md"), "# agents");
  fs.symlinkSync(path.join(project.repo_path, "AGENTS.md"), path.join(project.repo_path, ".claude", "linked-agents.md"));
  assert.equal((await api("DELETE /api/projects/:projectId/ai-config/file", { params, query: { path: ".claude/linked-agents.md" } })).status, 200);
  const recreatedProjLink = await api("POST /api/projects/:projectId/ai-config/create", { params, body: { path: ".claude/linked-agents.md" } });
  assert.equal(recreatedProjLink.status, 201);
  assert.equal(recreatedProjLink.body.scope, "project");
  assert.equal(recreatedProjLink.body.created_link, true);

  // 「ファイル」タブからの保存前フック（P12）: サブフォルダ AGENTS.md・.github/instructions/ を写し、.cc-writes・workflows を除く
  fs.mkdirSync(path.join(project.repo_path, "sub"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, "sub", "AGENTS.md"), "# old sub");
  fs.mkdirSync(path.join(project.repo_path, ".github", "instructions", "nested"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, ".github", "instructions", "nested", "a.instructions.md"), "# old inst");
  fs.mkdirSync(path.join(project.repo_path, ".claude", ".cc-writes"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, ".claude", ".cc-writes", "tmp.txt"), "old");
  fs.mkdirSync(path.join(project.repo_path, ".github", "workflows"), { recursive: true });
  fs.writeFileSync(path.join(project.repo_path, ".github", "workflows", "ci.yml"), "name: old");

  await api("PUT /api/projects/:projectId/file", { params, body: { path: "sub/AGENTS.md", content: "# new sub", base_hash: null } });
  await api("PUT /api/projects/:projectId/file", {
    params,
    body: { path: ".github/instructions/nested/a.instructions.md", content: "# new inst", base_hash: null },
  });
  const subSnaps = await api("GET /api/projects/:projectId/ai-config/snapshots", { params, query: { path: "sub/AGENTS.md" } });
  assert.equal(subSnaps.body.snapshots.length, 1);

  const entriesRoot = path.join(k.paths.dataDir, "file-snapshots", "ai-config", "entries");
  const countBeforeExcluded = fs.readdirSync(entriesRoot).length;
  await api("PUT /api/projects/:projectId/file", { params, body: { path: ".claude/.cc-writes/tmp.txt", content: "new", base_hash: null } });
  await api("PUT /api/projects/:projectId/file", { params, body: { path: ".github/workflows/ci.yml", content: "name: new", base_hash: null } });
  assert.equal(fs.readdirSync(entriesRoot).length, countBeforeExcluded);
});
