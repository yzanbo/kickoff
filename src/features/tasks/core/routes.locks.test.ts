// API のテスト: タスクのロック（青の状態で、作業を頼まれたチャットかその子孫が作業中のあいだ、人の移し・確かめ・［続ける］を断る）と、
// 作業を頼まれたチャットの人の道での決まり・要約の lock の種類と知らせの文・ロックが変わったときの SSE の送り直し。AI のツールの道は tools.locks.test.ts、
// 送信待ちの依頼（queued）は routes.requests.test.ts・routes.reviewQueue.test.ts
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { NewTaskChatBody, StartTaskChatBody, TaskDetail, TaskPatch } from "@shared/tasks/types";
import { isBusy, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until } from "@/app/core/testing/testServer";

function setupLocks() {
  const t = setup({ features: ["tasks", "queue"] });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const lockNow = async () => (await detail()).task.lock;
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  const newChat = (body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body });
  const startChat = (body: StartTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body });
  /** いまあるチャット（parent を渡せばその子チャット） */
  const chat = (title: string, parent?: number) =>
    t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) });
  /** タスクのルートを通らずにチャットへ送る（later なら作業中は送信待ちへ） */
  const send = (chatId: number, text: string, when?: "later") => t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text, ...(when ? { when } : {}) } });
  /** ステップを 1 つ書いて実装中にしたタスク（作業を頼まれたチャットはまだない） */
  const implementing = async () => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ロック" } })).status, 201);
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
    assert.equal((await patch({ state: "impl_waiting", via: "menu" })).status, 200);
    assert.equal((await patch({ state: "implementing", via: "start" })).status, 200);
    assert.equal((await detail()).task.worker_chat_id, null);
  };
  /** 実装中の［続ける］をいまあるチャットで頼み、そのチャットを作業を頼まれたチャットにする */
  const askContinue = async (chatId: number) => {
    const res = await startChat({ chat_id: chatId, text: "続けて", kind: "continue" });
    assert.equal(res.status, 200, errorOf(res));
    assert.deepEqual([res.body.detail.task.state, res.body.detail.task.worker_chat_id], ["implementing", chatId]);
  };
  return { ...t, projectId, params, detail, lockNow, patch, newChat, startChat, chat, send, implementing, askContinue };
}

test("ロック中は、人のメニュー・ドラッグ・知らせのボタン・元に戻す・頼むルートの移しと確かめ・［続ける］を断り、名前とステップの書き込みは通す。止まると外れて移せる", async () => {
  const t = setupLocks();
  const { call, provider, projectId, detail, lockNow, patch, newChat, startChat, chat, implementing, askContinue } = t;
  await implementing();
  const worker = chat("実装");
  const release = provider.hold();
  await askContinue(worker.id);
  await until(async () => (await lockNow()) !== null);
  assert.deepEqual(await lockNow(), { kind: "busy", chat_id: worker.id, chat_name: "実装", has_queue: false });

  const moveNotice = "チャット「実装」で AI が作業中です。止めてから移せます";
  for (const body of [
    { state: "impl_review_waiting", via: "menu" },
    { state: "impl_review_waiting", via: "drag" },
    { state: "impl_reviewing", via: "notice" },
    { state: "impl_step_writing", via: "undo" },
    { state: "impl_review_fixing", via: "start" },
    { state: "cancelled", via: "menu", name: "名前も一緒に" },
  ] satisfies TaskPatch[]) {
    const res = await patch(body);
    assert.deepEqual([res.status, errorOf(res)], [409, moveNotice], body.via);
  }
  // 確かめを押して移すときも断り、確かめは残す（AI のツールと同じ形の行を入れる）
  const taskId = (t.k.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND number = 1").get(projectId) as { id: number }).id;
  const proposal = t.k.db
    .prepare("INSERT INTO task_proposals (project_id, task_id, kind, payload, status) VALUES (?, ?, 'cancel', ?, 'pending') RETURNING id")
    .get(projectId, taskId, JSON.stringify({ reason: "やめる" })) as { id: number };
  const accepted = await t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: proposal.id }, body: {} });
  assert.deepEqual([accepted.status, errorOf(accepted)], [409, moveNotice]);
  assert.equal((await detail()).proposals.find((p) => p.id === proposal.id)?.status, "pending");

  // ［続ける］は、同じチャット・ほかのチャット・新しいチャットのどれでも断り、何も送らない
  const sent = provider.prompts.length;
  const askNotice = "チャット「実装」で AI が作業中です。止めてから頼めます";
  for (const res of [
    await startChat({ chat_id: worker.id, text: "続けて", kind: "continue" }),
    await startChat({ chat_id: chat("ほか").id, text: "続けて", kind: "continue" }),
    await newChat({ text: "続けて", kind: "continue" }),
  ]) {
    assert.deepEqual([res.status, errorOf(res)], [409, askNotice]);
  }
  assert.equal(provider.prompts.length, sent);

  // 人の名前・ステップの書き込みは断らず、作業を頼まれたチャットも変えない
  assert.equal((await patch({ name: "名前を変える" })).status, 200);
  assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: t.params, body: { text: "足す" } })).status, 201);
  assert.deepEqual([(await detail()).task.state, (await detail()).task.worker_chat_id], ["implementing", worker.id]);

  release();
  await untilIdle({ call }, worker.id);
  await until(async () => (await lockNow()) === null);
  // 外れたら移せ、青でない状態へ移ると作業を頼まれたチャットは空になる
  const moved = await patch({ state: "impl_review_waiting", via: "menu" });
  assert.equal(moved.status, 200);
  assert.deepEqual([moved.body.task.state, moved.body.task.worker_chat_id, moved.body.task.lock], ["impl_review_waiting", null, null]);
});

test("ロックの種類: 送信待ちがあれば添え、ターンの中で答えを待っていればそのチャット、作業を頼まれたチャットが空きで子チャットが作業中なら子チャットの名前を出す", async () => {
  const t = setupLocks();
  const { call, provider, projectId, lockNow, patch, chat, send, implementing, askContinue } = t;
  await implementing();
  const worker = chat("実装");
  const child = chat("子", worker.id);
  const release = provider.hold();
  await askContinue(worker.id);
  const queued = (await send(worker.id, "次も", "later")).body;
  assert.equal("result" in queued ? queued.result : null, "queued");
  await until(async () => (await lockNow())?.has_queue === true);
  const refuse = async () => errorOf(await patch({ state: "impl_review_waiting", via: "menu" }));
  assert.equal(await refuse(), "チャット「実装」で AI が作業中です。送信待ちを止めてから止めると移せます");

  // 承認のカード（ターンの中で答えを待つ）。中断で閉じると作業中に戻る
  const abort = new AbortController();
  t.approvals.request({ chatId: worker.id, projectId }, { kind: "permission", toolName: "Bash", input: {}, canRemember: false }, abort.signal);
  assert.deepEqual(await lockNow(), { kind: "answer_waiting", chat_id: worker.id, chat_name: "実装", has_queue: true });
  assert.equal(await refuse(), "チャット「実装」の AI が返事を待っています。止めると移せます（答えると作業が続きます）");
  abort.abort();
  assert.equal((await lockNow())?.kind, "busy");

  // 止めずに終わると送信待ちの次が送られ、それも終わると外れる
  release();
  await until(async () => provider.prompts.length === 2 && !(await isBusy({ call }, worker.id)));
  await until(async () => (await lockNow()) === null);

  const releaseChild = provider.hold();
  assert.equal((await send(child.id, "子の作業")).status, 200);
  await until(async () => (await lockNow()) !== null);
  assert.deepEqual(await lockNow(), { kind: "busy", chat_id: child.id, chat_name: "子", has_queue: false });
  assert.equal(await refuse(), "チャット「子」で AI が作業中です。止めてから移せます");
  releaseChild();
  await untilIdle({ call }, child.id);
  await until(async () => (await lockNow()) === null);
});

test("作業を頼まれたチャット（人の道）: 新しいチャットで頼むとそのチャット、元に戻すボタンで青の状態へ戻すと空になる", async () => {
  const { call, patch, newChat, implementing } = setupLocks();
  await implementing();
  const made = await newChat({ text: "続けて", kind: "continue" });
  assert.equal(made.status, 201);
  assert.equal(made.body.detail.task.worker_chat_id, made.body.chat.id);
  await untilIdle({ call }, made.body.chat.id);
  const undone = await patch({ state: "impl_step_writing", via: "undo" });
  assert.deepEqual([undone.status, undone.body.task.state, undone.body.task.worker_chat_id], [200, "impl_step_writing", null]);
});

test("ロックが変わると、そのタスクの知らせ（tasks）を出し直す（タスクのルートを通らない送信でも。関係のないチャットの作業では出さない）", async () => {
  const { bus, call, provider, projectId, lockNow, chat, send, implementing, askContinue } = setupLocks();
  await implementing();
  const worker = chat("実装");
  await askContinue(worker.id);
  await untilIdle({ call }, worker.id);
  await until(async () => (await lockNow()) === null);
  const events: BusEvent[] = [];
  onTestFinished(bus.subscribe((e) => void events.push(e)));
  const published = () => events.filter((e) => e.type === "tasks" && e.project_id === projectId && e.number === 1).length;

  const other = chat("ほか");
  assert.equal((await send(other.id, "関係ない")).status, 200);
  await untilIdle({ call }, other.id);
  assert.equal(published(), 0);

  const release = provider.hold();
  assert.equal((await send(worker.id, "もう少し")).status, 200);
  await until(() => published() === 1);
  assert.equal((await lockNow())?.kind, "busy");
  release();
  await until(() => published() === 2);
  assert.equal(await lockNow(), null);
  await untilIdle({ call }, worker.id);
  assert.equal(published(), 2);
});
