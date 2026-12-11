// 実行の門のテスト（本物と同じ組み立てのコアを API で動かす）: 信頼していない・まだ聞いていないプロジェクトでは AI を始めず、送信待ちに留める。
// 答えを待つなら回答待ち（trust）にし、信頼・答えたら送る。1 つずつ止められない AI（agy）は増えた MCP でも待つ
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { until } from "@/foundation/core/testing/until";
import { setup } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy, liveOf, sendAndWait } from "@/features/chat/core/testing";

type Ctx = ReturnType<typeof setup>;

/** 作業場所に Claude の .mcp.json を置く */
const writeMcpJson = (dir: string, names: readonly string[]) =>
  fs.writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: "node", args: [`${n}.mjs`] }])) }));

/** 作業場所に agy の MCP の設定を置く */
const writeAgyMcp = (dir: string, names: readonly string[]) => {
  fs.mkdirSync(path.join(dir, ".agents"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".agents/mcp_config.json"), JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: "node", args: [`${n}.mjs`] }])) }));
};

/** 新しいチャットを作る（始めたかは待たない） */
async function newChat(ctx: Ctx, text: string, provider?: string): Promise<Chat> {
  const res = await ctx.call("POST", `/api/projects/${ctx.project.id}/chats`, { text, ...(provider ? { provider } : {}) });
  assert.equal(res.status, 201);
  return res.body as Chat;
}

const queuedTexts = async (ctx: Ctx, chatId: number) => (await liveOf(ctx, chatId)).queue.messages.map((m) => m.text);
const askKinds = (ctx: Ctx, chatId: number) => ctx.approvals.list({ chatId }).map((a) => a.kind);
const userTexts = async (ctx: Ctx, chatId: number) => (await eventsOf(ctx, chatId, { types: ["user"] })).flatMap((e) => (e.type === "user" ? [e.data.text] : []));

/** その文を送って作業が終わるまで待つ */
const untilSent = (ctx: Ctx, chatId: number, text: string) => until(async () => (await userTexts(ctx, chatId)).includes(text) && !(await isBusy(ctx, chatId)) && (await chatOf(ctx, chatId)).status === "completed");

test("未確認で置き場がある: 新しいチャットの依頼は始めずに送信待ちに置き、回答待ちにする。信頼したら送って回答待ちを外す", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project } = ctx;
  writeMcpJson(project.repo_path, ["db"]);
  const chat = await newChat(ctx, "調べて");
  assert.equal(chat.status, "completed");
  assert.deepEqual(await queuedTexts(ctx, chat.id), ["調べて"]);
  assert.deepEqual(askKinds(ctx, chat.id), ["trust"]);
  // 送信待ちの見出しは、送れなかったでなく信頼で留めていると出す
  assert.equal((await liveOf(ctx, chat.id)).queue.waiting, "trust");
  // 発言は送るときに残す
  assert.deepEqual(await userTexts(ctx, chat.id), []);
  // カードの答えでは信頼を決めない
  const id = ctx.approvals.list({ chatId: chat.id })[0]!.id;
  assert.equal((await api("POST /api/approvals/:approvalId", { params: { approvalId: id }, body: { action: "allow" } })).status, 409);

  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  await untilSent(ctx, chat.id, "調べて");
  assert.deepEqual(askKinds(ctx, chat.id), []);
  assert.deepEqual(await queuedTexts(ctx, chat.id), []);
});

test("信頼していない: 送った指示は送信待ちに残し、回答待ちにはしない。信頼に変えたら送る。置き場のないプロジェクトは聞かずに動く", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project } = ctx;
  // 置き場がなければ、未確認でも止めない
  const plain = await sendAndWait(ctx, { projectId: project.id, text: "はじめ" });
  writeMcpJson(project.repo_path, ["db"]);
  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "untrusted", mcps: [] } });
  const sent = await api("POST /api/chats/:chatId/messages", { params: { chatId: plain }, body: { text: "続き", when: "now" } });
  assert.equal(sent.status, 200);
  assert.equal((sent.body as { result: string }).result, "queued");
  assert.deepEqual(await queuedTexts(ctx, plain), ["続き"]);
  assert.deepEqual(askKinds(ctx, plain), []);
  assert.equal((await liveOf(ctx, plain)).queue.waiting, "trust");

  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  await untilSent(ctx, plain, "続き");
});

test("増えた MCP: 1 つずつ止められる AI（Claude）は待たずに始め、止められない AI（agy）は送信待ちで待つ。答えたら送り、使わないにしたら agy は使えないまま", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project } = ctx;
  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [] } });
  writeMcpJson(project.repo_path, ["db"]);
  writeAgyMcp(project.repo_path, ["web"]);

  const claude = await newChat(ctx, "Claude で", "claude");
  await untilSent(ctx, claude.id, "Claude で");

  const agy = await newChat(ctx, "agy で", "gemini");
  assert.deepEqual(await queuedTexts(ctx, agy.id), ["agy で"]);
  assert.deepEqual(askKinds(ctx, agy.id), ["trust"]);
  // 使わないにすると、答えは待たないが agy は始めない（帯で使うに変えるまで）
  await api("POST /api/projects/:projectId/trust/mcps", { params: { projectId: project.id }, body: { answers: [{ file: ".agents/mcp_config.json", name: "web", answer: "skip" }] } });
  assert.deepEqual(askKinds(ctx, agy.id), []);
  assert.deepEqual(await queuedTexts(ctx, agy.id), ["agy で"]);
  await api("POST /api/projects/:projectId/trust/mcps", { params: { projectId: project.id }, body: { answers: [{ file: ".agents/mcp_config.json", name: "web", answer: "use" }] } });
  await untilSent(ctx, agy.id, "agy で");
});

test("止めて始める: まだ答えていない・使わないにした MCP を作業に渡して帯に知らせ、作業中に使うと答えたらその MCP の起動を頼む。次の作業からは使うものを止めない", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project, provider, bus } = ctx;
  const db = { file: ".mcp.json", name: "db" };
  const web = { file: ".mcp.json", name: "web" };
  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [] } });
  writeMcpJson(project.repo_path, ["db", "web"]);
  await api("POST /api/projects/:projectId/trust/mcps", { params: { projectId: project.id }, body: { answers: [{ ...web, answer: "skip" }] } });
  const told: unknown[] = [];
  onTestFinished(bus.subscribe((e) => void (e.type === "chat_mcps" && told.push(e.stopped))));

  const release = provider.hold();
  const chat = await newChat(ctx, "止めて始める", "claude");
  await until(() => provider.prompts.some((p) => p.includes("止めて始める")));
  assert.deepEqual(provider.lastStoppedMcps, [db, web]);
  assert.deepEqual(told, [[db, web]]);
  assert.deepEqual((await api("GET /api/chats/:chatId/trust", { params: { chatId: chat.id } })).body.stopped, [db, web]);
  await api("POST /api/projects/:projectId/trust/mcps", { params: { projectId: project.id }, body: { answers: [{ ...db, answer: "use" }] } });
  assert.deepEqual(provider.startedMcps, [db]);
  assert.deepEqual(told.at(-1), [web]);
  release();
  await untilSent(ctx, chat.id, "止めて始める");

  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "次", when: "now" } });
  await untilSent(ctx, chat.id, "次");
  assert.deepEqual(provider.lastStoppedMcps, [web]);
  assert.equal(told.length, 2);
});

test("作業場所が変わって始められるようになった送信待ちは、チャットの帯を読み直したときに送る（MCP の設定を外した）", async () => {
  const ctx = setup({ features: ["projectTrust"] });
  const { api, project } = ctx;
  await api("PUT /api/projects/:projectId/trust", { params: { projectId: project.id }, body: { trust: "trusted", mcps: [] } });
  writeAgyMcp(project.repo_path, ["web"]);
  const agy = await newChat(ctx, "あとで", "gemini");
  assert.deepEqual(askKinds(ctx, agy.id), ["trust"]);
  fs.rmSync(path.join(project.repo_path, ".agents/mcp_config.json"));
  await api("GET /api/chats/:chatId/trust", { params: { chatId: agy.id } });
  await untilSent(ctx, agy.id, "あとで");
  assert.deepEqual(askKinds(ctx, agy.id), []);
});
