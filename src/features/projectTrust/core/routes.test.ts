// API のテスト: プロジェクトの信頼（作業場所で見つけたもの・信頼を決める・MCP に答える・忘れる・共通は決められない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { sendAndWait } from "@/features/chat/core/testing";

/** 作業場所に Claude の .mcp.json を置く */
const writeMcpJson = (dir: string, names: readonly string[]) =>
  fs.writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: "node", args: [`${n}.mjs`] }])) }));

test("チャットの信頼: 未確認は trust が null で、作業場所で見つけた MCP を返す（読むたびに見直す）", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "こんにちは" });
  const before = await api("GET /api/chats/:chatId/trust", { params: { chatId } });
  assert.equal(before.status, 200);
  assert.deepEqual(before.body.trust, { project_id: project.id, trust: null, decided_at: null, mcps: [] });
  assert.deepEqual(before.body.found.places, []);

  writeMcpJson(project.repo_path, ["db"]);
  const after = await api("GET /api/chats/:chatId/trust", { params: { chatId } });
  assert.deepEqual(after.body.found.places, [".mcp.json"]);
  assert.deepEqual(after.body.found.mcps.map((m) => [m.provider, m.name, m.command]), [["claude", "db", "node db.mjs"]]);
  // 本体の作業場所を見る（設定の画面の一覧）
  const found = await api("GET /api/projects/:projectId/trust/found", { params: { projectId: project.id } });
  assert.deepEqual(found.body, after.body.found);
  assert.equal((await api("GET /api/chats/:chatId/trust", { params: { chatId: 999 } })).status, 404);
});

test("信頼を決める: 信頼すると並べた MCP を使うと覚え、増えた MCP に答え、忘れられる（変わるたびに project_trust を知らせる）", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, bus, project } = ctx;
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const params = { projectId: project.id };

  const trusted = await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  assert.equal(trusted.status, 200);
  assert.equal(trusted.body.trust, "trusted");
  assert.deepEqual(trusted.body.mcps.map((m) => [m.name, m.answer]), [["db", "use"]]);
  const answered = await api("POST /api/projects/:projectId/trust/mcps", { params, body: { answers: [{ file: ".mcp.json", name: "web", answer: "skip" }] } });
  assert.deepEqual(answered.body.mcps.map((m) => [m.name, m.answer]), [["db", "use"], ["web", "skip"]]);
  const forgot = await api("POST /api/projects/:projectId/trust/mcps/forget", { params, body: { mcps: [{ file: ".mcp.json", name: "web" }] } });
  assert.deepEqual(forgot.body.mcps.map((m) => m.name), ["db"]);
  assert.deepEqual((await api("GET /api/projects/:projectId/trust", { params })).body, forgot.body);

  const changes = events.filter((e) => e.type === "project_trust");
  assert.equal(changes.length, 3);
  assert.deepEqual(changes.at(-1), { type: "project_trust", trust: forgot.body });

  // 取り消すと信頼していない（覚えた MCP の答えは残す。信頼し直しても使わないにしたものは戻さない）
  const revoked = await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "untrusted", mcps: [] } });
  assert.equal(revoked.body.trust, "untrusted");
  assert.deepEqual(revoked.body.mcps.map((m) => m.name), ["db"]);
});

test("形の違う本文・ないプロジェクトは断り、共通は信頼を決められず作業場所も見ない", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, store, project } = ctx;
  const params = { projectId: project.id };
  assert.equal((await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "maybe", mcps: [] } as never })).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/trust/mcps", { params, body: { answers: [] } })).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/trust/mcps", { params, body: { answers: [{ file: "", name: "db", answer: "use" }] } })).status, 400);
  assert.equal((await api("GET /api/projects/:projectId/trust", { params: { projectId: 999 } })).status, 404);

  const work = `${project.repo_path}-common`;
  fs.mkdirSync(work);
  writeMcpJson(work, ["db"]);
  const common = store.projects.create({ name: "共通", repo_path: work, provider: "claude", kind: "common" });
  const refused = await api("PUT /api/projects/:projectId/trust", { params: { projectId: common.id }, body: { trust: "trusted", mcps: [] } });
  assert.equal(refused.status, 400);
  assert.match(errorOf(refused), /共通は/);
  assert.deepEqual((await api("GET /api/projects/:projectId/trust/found", { params: { projectId: common.id } })).body.places, []);
});

test("/ のコマンド: 始めさせない作業場所（まだ聞いていない・信頼していない）では作業場所の設定を読まずに聞き、信頼したら読む。増えた MCP は止めて読み、扱いが変われば取り直す", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, call, project, provider } = ctx;
  provider.commandList = [{ name: "review", description: "", argument_hint: "" }];
  const params = { projectId: project.id };
  /** その AI の / のコマンドを聞き、プロバイダーに渡った作業場所の扱いを返す */
  const scopeOf = async (ai: string) => {
    provider.lastCommandsScope = null;
    const res = await call("GET", `/api/projects/${project.id}/commands?provider=${ai}`);
    assert.deepEqual(res.body, provider.commandList);
    return provider.lastCommandsScope;
  };
  writeMcpJson(project.repo_path, ["db"]);
  assert.deepEqual(await scopeOf("claude"), { workplace: false, stoppedMcps: [] });
  await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  assert.deepEqual(await scopeOf("claude"), { workplace: true, stoppedMcps: [] });
  writeMcpJson(project.repo_path, ["db", "web"]);
  assert.deepEqual(await scopeOf("claude"), { workplace: true, stoppedMcps: [{ file: ".mcp.json", name: "web" }] });
  // 同じ扱いなら覚えた一覧を使う（プロバイダーに聞き直さない）
  assert.equal(await scopeOf("claude"), null);
  await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "untrusted", mcps: [] } });
  assert.deepEqual(await scopeOf("codex"), { workplace: false, stoppedMcps: [] });
});

test("ultracode を使えるか: 始めさせない作業場所（まだ聞いていない・信頼していない）では作業場所の設定を読まずに聞き、信頼したら読む。扱いが変われば聞き直す", async () => {
  const { api, call, project, provider } = setup({ features: ["projectTrust"] });
  const params = { projectId: project.id };
  /** 聞いて、プロバイダーに渡った作業場所の扱いを返す（覚えた答えで済ませたら undefined。使える答えは、作業場所の扱いとモデルごとに覚える） */
  const scopeOf = async (model = "opus") => {
    provider.ultracodeAsks = [];
    assert.equal((await call("GET", `/api/projects/${project.id}/ultracode?model=${model}`)).status, 200);
    return provider.ultracodeAsks.at(-1)?.[1];
  };
  writeMcpJson(project.repo_path, ["db"]);
  assert.deepEqual(await scopeOf(), { workplace: false, stoppedMcps: [] });
  await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  assert.deepEqual(await scopeOf(), { workplace: true, stoppedMcps: [] });
  assert.equal(await scopeOf(), undefined);
  await api("PUT /api/projects/:projectId/trust", { params, body: { trust: "untrusted", mcps: [] } });
  assert.deepEqual(await scopeOf("sonnet"), { workplace: false, stoppedMcps: [] });
});
