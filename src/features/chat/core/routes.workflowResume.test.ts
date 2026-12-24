// API のテスト: 止まったワークフローの再開。どの道（［再開］・まとめて・送信待ち・通信の切断・起動時の確かめ）でも、要る値を AI に渡し、頼んだものだけを発言の記録に残す
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import { ScriptedProvider } from "@/features/ai/core/testing";
import type { ProviderCallbacks, ProviderTurnResult } from "@/features/ai/core/index";
import type { TestStores } from "@/app/core/testing/testStore";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import type { WorkflowRunData } from "@shared/ai/workflowRun";

const runOf = (taskId: string, patch: Partial<WorkflowRunData> = {}): WorkflowRunData => ({
  task_id: taskId, tool_use_id: `tu-${taskId}`, name: taskId, run_id: `wf_${taskId}`, script: `workflows/scripts/${taskId}.js`, session_id: "s1", status: "cut", phase: null, agents: [], duration_ms: null, ...patch,
});
const DONE: ProviderTurnResult = { status: "completed", sessionId: "s1", result: "済み" };
const LINE = (taskId: string, args = "") => `- 「${taskId}」 resumeFromRunId: wf_${taskId} / scriptPath: /sessions/s1/workflows/scripts/${taskId}.js${args}`;

/** 止まった作業の記録（始めた呼び出し・様子・作業の終わり） */
function stoppedTurn(store: TestStores, chatId: number, runs: WorkflowRunData[], args: Record<string, unknown> = {}) {
  store.events.add(chatId, { type: "user", text: "調べて", message_uuid: randomUUID() });
  for (const run of runs) {
    const input = run.task_id in args ? { script: "…", args: args[run.task_id] } : { script: "…" };
    if (run.tool_use_id) store.events.add(chatId, { type: "tool_use", id: run.tool_use_id, name: "Workflow", input });
    store.events.add(chatId, { type: "workflow", ...run });
  }
  store.events.add(chatId, { type: "result", status: "cancelled" });
}

/** 止まったチャットと、渡した順に台本を進める偽の AI（台本がなければすぐ終わる） */
function stoppedChat(runs: WorkflowRunData[], args: Record<string, unknown> = {}, script: ((cb: ProviderCallbacks) => Promise<ProviderTurnResult> | ProviderTurnResult)[] = []) {
  const provider = new ScriptedProvider(async (_params, cb) => (await script.shift()?.(cb)) ?? DONE);
  const core = setup({ features: ["chat", "queue"], provider });
  const chatId = core.store.chats.create({ project_id: core.project.id, provider: "claude", title: "c", status: "cancelled", model: null }).id;
  core.store.chats.update(chatId, { session_id: "s1" });
  stoppedTurn(core.store, chatId, runs, args);
  const asked = () => core.store.events.list(chatId, { types: ["user"] }).map((e) => (e.type === "user" ? e.data.resume_workflows : undefined));
  return { ...core, provider, chatId, asked };
}

test("［再開］: 要る値を指示の後ろに添えて AI に渡し、発言の記録には文を残さず、頼んだものだけを残す", async () => {
  const { api, provider, runner, store, chatId, asked } = stoppedChat([runOf("w1"), runOf("w2")], { w1: { files: ["a.ts"] }, w2: "文字" });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "再開して", when: "now", resume_workflows: ["w1", "ない"] } });
  await until(() => !runner.isBusy(chatId));
  const [head, ...lines] = provider.calls[0].prompt.split("\n").slice(2);
  assert.match(head, /^次のワークフローが途中で止まっています。.*初めからやり直さずに/);
  assert.deepEqual(lines, [LINE("w1", ' / args: {"files":["a.ts"]}')]);
  const said = store.events.list(chatId, { types: ["user"] }).at(-1)!;
  assert.equal(said.type === "user" && said.data.text, "再開して");
  assert.deepEqual(asked(), [undefined, ["w1"]]);
});

test("まとめて（stopped）: 止まった作業のものを全部頼む。args は文字でも JSON で渡し、渡していなければ書かず、長ければ省いたと書く", async () => {
  const { api, provider, runner, chatId, asked } = stoppedChat([runOf("w1"), runOf("w2"), runOf("w3"), runOf("止めた", { status: "stopped" })], { w1: "文字", w3: "あ".repeat(6000) });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて", resume_workflows: "stopped" } });
  await until(() => !runner.isBusy(chatId));
  const lines = provider.calls[0].prompt.split("\n").slice(3);
  assert.deepEqual(lines.slice(0, 2), [LINE("w1", ' / args: "文字"'), LINE("w2")]);
  assert.match(lines[2], /args: 前に呼んだときと同じもの/);
  assert.deepEqual(asked().at(-1), ["w1", "w2", "w3"]);
});

test("頼めないもの（スクリプトがない・会話が替わった・もう再開した）は値を渡さず、理由を知らせてもらい、頼んだ印も残さない", async () => {
  const { api, provider, runner, chatId, asked } = stoppedChat([runOf("w1"), runOf("w2", { session_id: "前の会話" }), runOf("w3"), runOf("w4", { run_id: "wf_w3" })]);
  provider.goneScripts.add("workflows/scripts/w1.js");
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "再開して", resume_workflows: ["w1", "w2", "w3"] } });
  await until(() => !runner.isBusy(chatId));
  assert.deepEqual(provider.calls[0].prompt.split("\n").slice(2), [
    "次のワークフローは、続きから再開できません。初めからやり直さずに、そのことを知らせてください。",
    "- 「w1」: スクリプトのファイルが見つかりません",
    "- 「w2」: いまの会話からは再開できません",
    "- 「w3」: もう再開しています",
  ]);
  assert.equal(asked().at(-1), undefined);
});

test("再開したときの呼び出しで args が省かれていたら、同じ Run ID の前の呼び出しから探す", async () => {
  const { api, provider, runner, chatId } = stoppedChat([runOf("w1"), runOf("w2", { run_id: "wf_w1", script: "workflows/scripts/w1.js" })], { w1: [1] });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "再開して", resume_workflows: ["w2"] } });
  await until(() => !runner.isBusy(chatId));
  assert.equal(provider.calls[0].prompt.split("\n").at(-1), "- 「w2」 resumeFromRunId: wf_w1 / scriptPath: /sessions/s1/workflows/scripts/w1.js / args: [1]");
});

test("送信待ちに入れても印を運び、まとめて送っても全部の分を頼む", async () => {
  let release = () => {};
  const { api, provider, runner, chatId, asked } = stoppedChat([runOf("w1"), runOf("w2")], {}, [() => new Promise<ProviderTurnResult>((resolve) => (release = () => resolve(DONE)))]);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "別の作業" } });
  await until(() => provider.calls.length === 1);
  for (const id of ["w1", "w2"]) await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: id, when: "later", resume_workflows: [id] } });
  await api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "set_paused", paused: true }] } });
  release();
  await until(() => !runner.isBusy(chatId));
  await api("POST /api/chats/:chatId/queue/send", { params: { chatId }, body: { mode: "all" } });
  await until(() => provider.calls.length === 2 && !runner.isBusy(chatId));
  assert.deepEqual(provider.calls[1].prompt.split("\n").slice(-2), [LINE("w1"), LINE("w2")]);
  assert.deepEqual(asked().at(-1), ["w1", "w2"]);
});

test("通信の切断: つながったら自動で再開するときに、止まったワークフローも頼む。待っている間は名前を知らせる", async () => {
  const cut = (cb: ProviderCallbacks): ProviderTurnResult => (cb.workflow?.(runOf("w1", { status: "running" })), { status: "failed", sessionId: "s1", error: "Connection error.", network: true });
  const { api, provider, runner, network, store, chatId, asked } = stoppedChat([], {}, [cut]);
  network.online = false;
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "調べて" } });
  await until(() => runner.live(chatId).reconnect !== null);
  assert.deepEqual(runner.live(chatId).reconnect?.workflows, ["w1"]);
  const notices = store.events.list(chatId, { types: ["notice"] }).flatMap((e) => (e.type === "notice" ? [e.data] : []));
  assert.deepEqual(notices.map((n) => n.stopped_workflows), [["w1"], undefined]);
  assert.match(notices[1].message, /ワークフロー 1 件（w1）も、続きから再開するよう頼みます。$/);
  network.online = true;
  await until(() => provider.calls.length === 2 && !runner.isBusy(chatId));
  assert.ok(provider.calls[1].prompt.startsWith(RESUME_PROMPT));
  assert.equal(provider.calls[1].prompt.split("\n").at(-1), LINE("w1"));
  assert.deepEqual(asked().at(-1), ["w1"]);
});

test("起動したときの確かめ: 途中で止まったワークフローの名前と進みを並べ、「続ける」で再開を頼む", async () => {
  let chatId = 0;
  const provider = new ScriptedProvider(async () => DONE);
  const { api, store, runner } = setup({
    features: ["chat", "queue"],
    provider,
    beforeStart: (store, project) => {
      chatId = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "running", model: null }).id;
      store.chats.update(chatId, { session_id: "s1" });
      store.events.add(chatId, { type: "user", text: "調べて", message_uuid: randomUUID() });
      const agent = { agent_id: null, label: "a", model: null, phase: null };
      store.events.add(chatId, { type: "workflow", ...runOf("w1", { status: "running", agents: [{ ...agent, state: "done" }, { ...agent, state: "running" }] }) });
      return store.chats.recoverInterrupted("アプリの終了により中断しました");
    },
  });
  const listed = (await api("GET /api/restart-resumes")).body;
  assert.deepEqual(listed.map((r) => r.workflows), [[{ name: "w1", done: 1, total: 2 }]]);
  await api("POST /api/restart-resumes", { body: { decisions: [{ chat_id: chatId, action: "continue" }] } });
  await until(() => provider.calls.length === 1 && !runner.isBusy(chatId));
  assert.equal(provider.calls[0].prompt.split("\n").at(-1), LINE("w1"));
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && e.data.stopped_workflows?.[0] === "w1"));
});

test("例外で終わった作業（result が残らない）のあとの、まとめての再開は、その作業で止まったものだけを頼む", async () => {
  const crash = (cb: ProviderCallbacks): ProviderTurnResult => {
    cb.workflow?.(runOf("w1", { status: "running" }));
    throw new Error("落ちた");
  };
  const { api, provider, runner, chatId, asked } = stoppedChat([runOf("前に中断したもの")], {}, [crash]);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "調べて" } });
  await until(() => !runner.isBusy(chatId));
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて", resume_workflows: "stopped" } });
  await until(() => provider.calls.length === 2 && !runner.isBusy(chatId));
  assert.deepEqual(asked().at(-1), ["w1"]);
});

test("作業中に「いま」で頼むと、作業を止めずに要る値を伝え、頼んだものを発言に残す", async () => {
  let release = () => {};
  const told: string[] = [];
  const busy = (cb: ProviderCallbacks) => {
    cb.control?.({ tell: (text) => Boolean(told.push(text)), stopTask: async () => {} });
    return new Promise<ProviderTurnResult>((resolve) => (release = () => resolve(DONE)));
  };
  const { api, provider, runner, chatId, asked } = stoppedChat([runOf("w1")], {}, [busy]);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "別の作業" } });
  await until(() => provider.calls.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "再開して", when: "now", resume_workflows: ["w1"] } });
  await until(() => asked().length === 3);
  assert.deepEqual(asked().at(-1), ["w1"]);
  assert.equal(told.at(-1)?.split("\n").at(-1), LINE("w1"));
  release();
  await until(() => !runner.isBusy(chatId));
  assert.equal(provider.calls.length, 1);
});

test("印の形が違えば 400", async () => {
  const { call, chatId } = stoppedChat([]);
  const refused = await call("POST", `/api/chats/${chatId}/messages`, { text: "再開して", resume_workflows: "all" });
  assert.equal(refused.status, 400);
  assert.ok(errorOf(refused));
});
