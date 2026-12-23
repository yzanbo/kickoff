// API のテスト: 止まった作業の取り消し（青の状態で作業を頼まれたチャットが入れ替わった・人か外の AI が青の状態から移したときに、前のチャットとその子孫の
// 通信の待ち・使用枠の確かめのカード・起動したときの確かめを取り消し、人が移したら次の実行に一度だけ知らせを添える）と、人の番の状態では取り消さないこと。
// 一続きの作業ごとの例外（頼まれる前に始まった印のない作業は残す・AI の印・AI が作った子チャットと孫）も。決まりは stoppedWorkModel.test.ts
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import { movedWhileStoppedNote } from "@shared/tasks/requests";
import type { StartTaskChatBody, TaskDetail, TaskPatch } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testFakes } from "@/app/core/testing/testEnv";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

type Server = ReturnType<typeof setup>;

/** 枠がもう戻った使用枠の上限（止まったら、すぐ再開しますかの確かめのカードを出す） */
const passedLimit = () => new Date(Date.now() - 120_000).toISOString();

/** タスク 1 を扱う形（projectId は、起動し直したあとも前の組み立てのプロジェクトを指す） */
function taskApi(t: Server, projectId = t.project.id) {
  const params = { projectId, number: 1 };
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const patch = async (body: TaskPatch) => {
    const res = await t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
    assert.equal(res.status, 200, errorOf(res));
  };
  const startChat = async (body: StartTaskChatBody) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body });
    assert.equal(res.status, 200, errorOf(res));
  };
  /** いまあるチャット（parent を渡せばその子チャット） */
  const chat = (title: string, parent?: number) =>
    t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) }).id;
  /** タスクのルートを通らずにチャットへ送り、その実行が終わるまで待つ（通信の切断で止めるなら、止まって再開を待つまで） */
  const send = async (chatId: number, text: string, opts: { network?: boolean } = {}) => {
    if (opts.network) t.provider.networkFailures = 1;
    assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } })).status, 200);
    await until(() => t.provider.prompts.at(-1) === text && !t.runner.isBusy(chatId) && (!opts.network || t.runner.live(chatId).reconnect !== null));
  };
  /** ステップを 1 つ書いて実装中にしたタスク（作業を頼まれたチャットはまだない） */
  const implementing = async () => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "取り消し" } })).status, 201);
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
    await patch({ state: "impl_waiting", via: "menu" });
    await patch({ state: "implementing", via: "start" });
  };
  /** 実装中の［続ける］をいまあるチャットで頼む（そのチャットが作業を頼まれたチャットになる） */
  const askContinue = (chatId: number) => startChat({ chat_id: chatId, text: "続けて", kind: "continue" });
  /** いまより前に始まった一続きの作業になるまで待つ（作業を頼まれたチャットになった時刻と同じミリ秒にしない） */
  const afterStart = (chatId: number) => until(() => t.k.clock.iso() > (t.runner.workChainOf(chatId)?.started_at ?? ""));
  return { params, detail, patch, startChat, chat, send, implementing, askContinue, afterStart };
}

/** そのチャットで送り（通信の切断で止めるなら止まるまで）、その作業の AI のツールを返す（作業が終わったあとに呼んでも、呼んだチャットとその一続きの作業は同じ） */
async function sendWithTools(t: Server, a: ReturnType<typeof taskApi>, chatId: number, text: string, opts: { network?: boolean } = {}) {
  const tools = watchTools(t, t.mcpTools);
  await a.send(chatId, text, opts);
  const servers = tools.lastTools();
  return (name: string, args: Record<string, unknown>) => tools.call(name, args, servers);
}

/** 実装待ちのタスク（ステップ 1 つ。作業を頼まれたチャットはまだない） */
async function waiting(t: Server, a: ReturnType<typeof taskApi>) {
  assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId: t.project.id }, body: { name: "取り消し" } })).status, 201);
  assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: a.params, body: { text: "作る" } })).status, 201);
  await a.patch({ state: "impl_waiting", via: "menu" });
}

test("通信の待ち: 青の状態で［続ける］からほかのチャットを選ぶと、前のチャットと子孫の自動の再開を取り消す（家系の外のチャットは再開する）", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network } = t;
  const a = taskApi(t);
  await a.implementing();
  const [worker, other, outside] = [a.chat("実装"), a.chat("ほか"), a.chat("家系の外")];
  const child = a.chat("子", worker);
  network.online = false;
  provider.networkFailures = 3;
  await a.askContinue(worker);
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: child }, body: { text: "子の作業" } })).status, 200);
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: outside }, body: { text: "ほかの作業" } })).status, 200);
  await until(() => [worker, child, outside].every((id) => runner.live(id).reconnect !== null));

  await a.askContinue(other);
  assert.equal((await a.detail()).task.worker_chat_id, other);
  assert.deepEqual(
    [worker, child, outside].map((id) => [runner.stoppedWork(id) !== null, runner.live(id).reconnect !== null]),
    [
      [false, false],
      [false, false],
      [true, true],
    ],
  );
  // つながると家系の外のチャットだけが再開する（取り消したチャットは、そのチャットで送れば続けられる）
  network.online = true;
  await until(() => provider.prompts.some((p) => p.startsWith(RESUME_PROMPT)) && !runner.isBusy(outside) && runner.stoppedWork(outside) === null);
  assert.equal(provider.prompts.filter((p) => p.startsWith(RESUME_PROMPT)).length, 1);
  // ［続ける］でほかのチャットを選んだだけ（人が移していない）なので、知らせは添えない
  await a.send(worker, "続きを");
  assert.ok(!provider.lastTurnContext?.includes("止まっているあいだに"));
});

test("使用枠の確かめのカード: 人が青の状態から移すと取り下げ、次の実行に一度だけ移した先を添える（最後まで終わるまでは添え直す）。人の番の状態からの移し・ボタンでは取り消さない", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, approvals, network } = t;
  const a = taskApi(t);
  await a.implementing();
  const worker = a.chat("実装");
  provider.usageLimits = [passedLimit()];
  await a.askContinue(worker);
  await until(() => approvals.list({ chatId: worker }).length === 1);

  await a.patch({ state: "impl_review_waiting", via: "menu" });
  assert.deepEqual([approvals.list({ chatId: worker }), runner.stoppedWork(worker)], [[], null]);
  // 通信の切断で止まった実行に添えたものは、その再開にも添え、最後まで終わったら添えない
  const note = movedWhileStoppedNote(1, "impl_review_waiting");
  network.online = false;
  await a.send(worker, "続きを", { network: true });
  assert.ok(provider.lastTurnContext?.includes(note));
  network.online = true;
  await until(() => (provider.prompts.at(-1)?.startsWith(RESUME_PROMPT) ?? false) && !runner.isBusy(worker) && runner.stoppedWork(worker) === null);
  assert.ok(provider.lastTurnContext?.includes(note));
  await a.send(worker, "次");
  assert.ok(!provider.lastTurnContext?.includes("止まっているあいだに"));

  // 人の番の状態から移しても、そこからボタン（［実行する］）でほかのチャットに頼んでも、止まった作業は残す（このタスクの作業でない相談の再開まで止めない）
  provider.usageLimits = [passedLimit()];
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: worker }, body: { text: "相談" } })).status, 200);
  await until(() => approvals.list({ chatId: worker }).length === 1);
  await a.patch({ state: "impl_waiting", via: "menu" });
  await a.startChat({ chat_id: a.chat("実行"), text: "実行して", kind: "execute" });
  assert.equal((await a.detail()).task.state, "impl_step_writing");
  assert.equal(approvals.list({ chatId: worker }).length, 1);
  assert.notEqual(runner.stoppedWork(worker), null);
});

test("作業を終えて止まった作業を頼まれたチャット: 取り消すものがなくても、人が青の状態から移すと次の実行に一度だけ移した先を添える", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider } = t;
  const a = taskApi(t);
  await a.implementing();
  const worker = a.chat("実装");
  await a.askContinue(worker);
  await until(() => provider.prompts.length > 0 && !runner.isBusy(worker));
  assert.equal(runner.stoppedWork(worker), null);

  await a.patch({ state: "impl_review_waiting", via: "menu" });
  await a.send(worker, "続きを");
  assert.ok(provider.lastTurnContext?.includes(movedWhileStoppedNote(1, "impl_review_waiting")));
  await a.send(worker, "次");
  assert.ok(!provider.lastTurnContext?.includes("止まっているあいだに"));
});

test("通信の待ち: 人が知らせのボタン・元に戻すで青の状態から移しても取り消す（どの道でも同じ）", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network } = t;
  const a = taskApi(t);
  await a.implementing();
  network.online = false;
  // ［続ける］で頼んだチャットが通信の待ちのまま、知らせのボタンでレビュー中へ移す（作業を頼まれたチャットは替えない）。
  // 同じチャットでもう一度待たせ、元に戻す（レビューを中断して戻す）で実装中へ戻す。どちらも青の状態から移す
  const worker = a.chat("実装");
  provider.networkFailures = 1;
  await a.askContinue(worker);
  await until(() => runner.live(worker).reconnect !== null);
  await a.patch({ state: "impl_reviewing", via: "notice" });
  assert.deepEqual([runner.stoppedWork(worker), runner.live(worker).reconnect], [null, null], "notice");
  await a.send(worker, "もう一度", { network: true });
  await a.patch({ state: "implementing", via: "undo" });
  assert.deepEqual([runner.stoppedWork(worker), runner.live(worker).reconnect], [null, null], "undo");
});

test("起動したときの確かめ: 作業中のまま終えた作業を頼まれたチャットは、起動し直したあと人が青の状態から移すと作業を続けるかを聞かず、次の実行に知らせを添える", async () => {
  const fakes = testFakes(tempDir());
  const dbFile = path.join(tempDir(), "kickoff.db");
  const first = setup({ features: ["tasks", "queue"], fakes, dbFile });
  const a = taskApi(first);
  await a.implementing();
  const worker = a.chat("実装");
  const release = first.provider.hold();
  await a.askContinue(worker);
  await until(() => first.runner.isBusy(worker));
  // アプリを終えて起動し直す
  first.runner.shutdown();
  release();
  await until(() => !first.runner.isBusy(worker));
  const next = setup({ features: ["tasks", "queue"], fakes, dbFile });
  const b = taskApi(next, first.project.id);
  assert.deepEqual(next.runner.restartResumes().map((r) => r.chat_id), [worker]);

  await b.patch({ state: "impl_review_waiting", via: "drag" });
  assert.deepEqual([next.runner.restartResumes(), next.runner.stoppedWork(worker)], [[], null]);
  await b.send(worker, "続きを");
  assert.ok(next.provider.lastTurnContext?.includes(movedWhileStoppedNote(1, "impl_review_waiting")));
});

test("頼まれる前に始まった作業: 印のない一続きの作業（依頼が送信待ちのあいだの相談）は、人が青の状態から移しても取り消さず、つながると再開する", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network } = t;
  const a = taskApi(t);
  await a.implementing();
  const worker = a.chat("実装");
  const release = provider.hold();
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: worker }, body: { text: "相談" } })).status, 200);
  await until(() => provider.prompts.at(-1) === "相談");
  const chain = runner.workChainOf(worker);
  assert.ok(chain);
  await a.afterStart(worker);
  await a.askContinue(worker);
  assert.equal((await a.detail()).task.worker_chat_id, worker);
  network.online = false;
  provider.networkFailures = 1;
  release();
  await until(() => runner.live(worker).reconnect !== null);

  await a.patch({ state: "impl_review_waiting", via: "menu" });
  assert.deepEqual(runner.stoppedWork(worker), { chain });
  network.online = true;
  await until(() => provider.prompts.some((p) => p.startsWith(RESUME_PROMPT)) && !runner.isBusy(worker) && runner.stoppedWork(worker) === null);
  // 取り消していないので、移した知らせも添えない
  assert.ok(!provider.lastTurnContext?.includes("止まっているあいだに"));
  assert.deepEqual(runner.workChainOf(worker), chain);
});

test("AI の印: 頼まれる前に始まった一続きの作業でも、その中で AI がこのタスクの青の状態へ移した・作業の書き込みをしていれば、人が移したときに取り消す", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network } = t;
  const a = taskApi(t);
  await waiting(t, a);
  const worker = a.chat("実装");
  network.online = false;
  const call = await sendWithTools(t, a, worker, "作業", { network: true });
  assert.notEqual(runner.stoppedWork(worker), null);
  await a.afterStart(worker);
  // 止まった作業の続きで AI が青の状態へ移す（いまの一続きの作業に印が付き、作業を頼まれたチャットになる）
  await call("edit_task", { kind: "state", number: 1, state: "impl_step_writing" });
  assert.equal((await a.detail()).task.worker_chat_id, worker);
  await a.patch({ state: "impl_waiting", via: "menu" });
  assert.equal(runner.stoppedWork(worker), null);

  // 作業の書き込み: 相談の作業中に［続ける］で頼まれ、止まった相談の続きで AI がステップにチェックを付けた
  await a.patch({ state: "implementing", via: "start" });
  const second = a.chat("実装 2");
  const tools = watchTools(t, t.mcpTools);
  const release = provider.hold();
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: second }, body: { text: "相談" } })).status, 200);
  // AI に渡したところまで待つ（ツールはそのときに渡る）
  await until(() => provider.prompts.at(-1) === "相談");
  const servers = tools.lastTools();
  await a.afterStart(second);
  await a.askContinue(second);
  provider.networkFailures = 1;
  release();
  await until(() => runner.live(second).reconnect !== null);
  await tools.call("check_step", { number: 1, step_id: (await a.detail()).steps[0].id }, servers);
  assert.equal((await a.detail()).task.worker_chat_id, second);
  await a.patch({ state: "impl_review_waiting", via: "menu" });
  assert.equal(runner.stoppedWork(second), null);
});

test("AI が作った子チャット: 取り消す側の一続きの作業で create_chat で作った子と、その下に AI が作った孫は、頼まれる前に始まった作業でも取り消す（人が作った子は自分の作業で見る）", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network, store } = t;
  const a = taskApi(t);
  await waiting(t, a);
  const worker = a.chat("実装");
  const call = await sendWithTools(t, a, worker, "作業");
  const made = runner.workChainOf(worker);
  // 作業を頼まれたチャットになる前に、AI が作った子・孫（create_chat と同じく作ったほうの一続きの作業を持つ）と人が作った子が止まる
  const child = store.chats.create({ project_id: t.project.id, provider: "claude", title: "AI が作った子", status: "completed", parent_chat_id: worker, creator_chain: made }).id;
  network.online = false;
  await a.send(child, "子の作業", { network: true });
  const grandchild = store.chats.create({ project_id: t.project.id, provider: "claude", title: "孫", status: "completed", parent_chat_id: child, creator_chain: runner.workChainOf(child) }).id;
  await a.send(grandchild, "孫の作業", { network: true });
  const byHuman = a.chat("人が作った子", worker);
  await a.send(byHuman, "人の子の作業", { network: true });
  for (const id of [child, grandchild, byHuman]) await a.afterStart(id);

  // 子を作った一続きの作業の中で AI が青の状態へ移す（印が付き、作業を頼まれたチャットになる）
  await call("edit_task", { kind: "state", number: 1, state: "impl_step_writing" });
  await a.patch({ state: "impl_waiting", via: "menu" });
  assert.deepEqual(
    [child, grandchild, byHuman].map((id) => runner.stoppedWork(id) !== null),
    [false, false, true],
  );
  network.online = true;
  await until(() => provider.prompts.some((p) => p.startsWith(RESUME_PROMPT)) && !runner.isBusy(byHuman) && runner.stoppedWork(byHuman) === null);
  assert.equal(provider.prompts.filter((p) => p.startsWith(RESUME_PROMPT)).length, 1);
});

test("外の AI: ほかのチャットの AI の作業の書き込みで作業を頼まれたチャットが入れ替わる・外の AI が青の状態から移すと、前のチャットの止まった作業を取り消す（知らせは添えない）", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const { runner, provider, network } = t;
  const a = taskApi(t);
  await a.implementing();
  const [worker, other, outside] = [a.chat("実装"), a.chat("ほか"), a.chat("外")];
  const step = (await a.detail()).steps[0].id;
  network.online = false;
  provider.networkFailures = 1;
  await a.askContinue(worker);
  await until(() => runner.live(worker).reconnect !== null);
  const write = await sendWithTools(t, a, other, "ほかの作業");
  await write("check_step", { number: 1, step_id: step });
  assert.deepEqual([(await a.detail()).task.worker_chat_id, runner.stoppedWork(worker)], [other, null]);

  // 入れ替わったチャットが止まったあと、その外の AI が青の状態から移す
  await a.send(other, "続き", { network: true });
  const move = await sendWithTools(t, a, outside, "外の作業");
  await move("edit_task", { kind: "state", number: 1, state: "impl_review_waiting" });
  assert.deepEqual([(await a.detail()).task.state, runner.stoppedWork(other)], ["impl_review_waiting", null]);
  await a.send(other, "また続き");
  assert.ok(!provider.lastTurnContext?.includes("止まっているあいだに"));
});

test("設計中: 作業の書き込みがなくても、ほかのチャットの AI が設計中を指定し直して続きを始めると、前のチャットの自動の再開を取り消す（2 つのチャットが同じ設計書を書かないように）", async () => {
  const t = setup({ features: ["tasks", "queue"] });
  const a = taskApi(t);
  await waiting(t, a);
  const [worker, other] = [a.chat("設計"), a.chat("ほか")];
  t.network.online = false;
  t.provider.networkFailures = 1;
  await a.startChat({ chat_id: worker, text: "設計して", kind: "design" });
  await until(() => t.runner.live(worker).reconnect !== null);
  assert.deepEqual([(await a.detail()).task.state, (await a.detail()).task.worker_chat_id], ["design_writing", worker]);

  const call = await sendWithTools(t, a, other, "続きを設計して");
  await call("edit_task", { kind: "state", number: 1, state: "design_writing" });
  assert.equal((await a.detail()).task.worker_chat_id, other);
  assert.deepEqual([t.runner.stoppedWork(worker), t.runner.live(worker).reconnect], [null, null]);
});
