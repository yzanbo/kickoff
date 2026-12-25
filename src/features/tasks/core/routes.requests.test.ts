// API のテスト: 頼むボタンの依頼の番号（どのボタンも押すたびに新しい番号を出していまの番号にし、送信待ちの印に番号と頼んだときの状態を入れる）・
// 人が移すといまの番号が消え、送信待ちに残った古い依頼は送る直前に外れて知らせが残る（後ろの指示は送る）・いまの依頼を送信待ちから消すと
// 作業を頼まれたチャットが空になりロックが外れる（古い依頼を消しても外れず、古い依頼だけなら送信待ちのロックの知らせにしない）・番号のない古い印と、
// 行 ID が違う印（消して取り込み直す前の行の依頼）・行 ID のない前の印も古い依頼として外す。
// 実装後レビューの依頼は routes.reviewQueue.test.ts
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { FixTaskChatBody, NewTaskChatBody, ReviewTaskChatBody, StartTaskChatBody, TaskDetail, TaskPatch } from "@shared/tasks/types";
import { isBusy, liveOf, noticesOf, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until } from "@/app/core/testing/testServer";

function setupRequests() {
  const t = setup({ features: ["tasks", "queue"] });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const lockNow = async () => (await detail()).task.lock;
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  const newChat = (body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body });
  const startChat = (body: StartTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body });
  const fixChat = (body: FixTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params, body });
  const reviewChat = (body: ReviewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/review-chat", { params, body });
  /** 最後に出した依頼の番号と、いまの依頼の番号（DB の列。要約には出さない） */
  const numbers = () => ({ ...(t.k.db.prepare("SELECT last_request_number AS last, request_number AS current FROM tasks WHERE project_id = ? AND number = 1").get(projectId) as object) });
  /** タスク 0001 の行 ID（依頼の印に入る） */
  const taskId = () => Number((t.k.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND number = 1").get(projectId) as { id: number }).id);
  const chat = (title: string) => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" });
  const send = (chatId: number, text: string, extra: { when?: "later"; hold?: boolean } = {}) => t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text, ...extra } });
  const queue = (chatId: number, commands: unknown[]) => t.api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands } as never });
  /** ステップを 1 つ書いて実装中にしたタスク（作業を頼まれたチャットはまだない） */
  const implementing = async () => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "依頼" } })).status, 201);
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
    assert.equal((await patch({ state: "impl_waiting", via: "menu" })).status, 200);
    assert.equal((await patch({ state: "implementing", via: "start" })).status, 200);
  };
  return { ...t, projectId, params, detail, lockNow, patch, newChat, startChat, fixChat, reviewChat, numbers, taskId, chat, send, queue, implementing };
}

test("どのボタン（new-chat・fix-chat・start-chat・review-chat）も押すたびに新しい依頼の番号を出していまの番号にし、人が移すといまの番号だけ消える", async () => {
  const t = setupRequests();
  const { api, call, projectId, params, patch, newChat, startChat, fixChat, reviewChat, numbers } = t;
  assert.equal((await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "番号" } })).status, 201);
  assert.deepEqual(numbers(), { last: 0, current: null });

  const reviewing = await newChat({ text: "仕様を見て", kind: "spec_review" });
  assert.equal(reviewing.status, 201);
  const chatId = reviewing.body.chat.id;
  assert.deepEqual([numbers(), reviewing.body.detail.task.worker_chat_id], [{ last: 1, current: 1 }, chatId]);
  await untilIdle({ call }, chatId);
  // 直すボタンには ☑ の付いた指摘が要る（人が足した指摘には付く）
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title: "用語の揺れ" } })).status, 201);
  assert.equal((await patch({ state: "spec_review_checking", via: "menu" })).status, 200);
  assert.deepEqual(numbers(), { last: 1, current: null });

  // 直すボタン・［続ける］も、押すたびに次の番号（同じチャットへ頼み直しても新しい番号）
  assert.equal((await fixChat({ chat_id: chatId, text: "直して", kind: "spec_fix" })).status, 200);
  assert.deepEqual(numbers(), { last: 2, current: 2 });
  await untilIdle({ call }, chatId);
  assert.equal((await startChat({ chat_id: chatId, text: "続けて", kind: "spec_fix" })).status, 200);
  assert.deepEqual(numbers(), { last: 3, current: 3 });
  await untilIdle({ call }, chatId);

  // 実装後レビュー（review-chat）も。断ったボタンは番号を出さない
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
  assert.equal((await patch({ state: "implementing", via: "start", impl_workplace: { kind: "main", worktree_path: null } })).status, 200);
  assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
  assert.deepEqual(numbers(), { last: 3, current: null });
  assert.equal((await startChat({ chat_id: chatId, text: "続けて", kind: "continue" })).status, 409);
  const review = await reviewChat({ chat_id: chatId, text: "レビューして" });
  assert.equal(review.status, 200, errorOf(review));
  assert.deepEqual(numbers(), { last: 4, current: 4 });
  await untilIdle({ call }, chatId);
});

test("止めた送信待ちに残った依頼は、人が状態を移すと古い依頼になり、送る直前に外れて知らせが残る（後ろの指示は送る）。印には行 ID・番号と頼んだときの状態が入る", async () => {
  const t = setupRequests();
  const { call, provider, projectId, lockNow, patch, startChat, numbers, taskId, chat, send, queue, implementing } = t;
  await implementing();
  const worker = chat("実装");
  const release = provider.hold();
  assert.equal((await send(worker.id, "先の作業")).status, 200);
  await until(() => provider.prompts.at(-1) === "先の作業");
  const asked = await startChat({ chat_id: worker.id, text: "続けて", kind: "continue" });
  assert.deepEqual([asked.status, asked.body.result, numbers()], [200, "queued", { last: 1, current: 1 }]);
  assert.equal((await send(worker.id, "後ろの指示", { when: "later" })).status, 200);
  // 印の中身はコアだけが読む（画面へは出さない）
  assert.deepEqual((await liveOf(t, worker.id)).queue.messages[0].gate?.payload, {});
  const [request] = t.runner.queueState(worker.id).messages;
  assert.deepEqual(request?.gate, { kind: "task_request", label: "タスク 0001 の依頼", payload: { project_id: projectId, task_id: taskId(), task_number: 1, request_number: 1, state: "implementing", records_workplace: true, reserved: null } });
  // 作業しているあいだは、送信待ちのいまの依頼でロックする
  assert.equal(errorOf(await patch({ state: "impl_review_waiting", via: "menu" })), "チャット「実装」の送信待ちに入っています。送信待ちから消すと移せます");

  // 送信待ちを止めて作業が終わると、作業中でないのでロックしない（使用枠の上限で止まったときと同じ）。そのあいだに人が移すと、いまの番号が消える
  assert.equal((await queue(worker.id, [{ op: "set_paused", paused: true }])).status, 200);
  release();
  await until(async () => !(await isBusy(t, worker.id)) && (await lockNow()) === null);
  assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
  assert.deepEqual(numbers(), { last: 1, current: null });

  // 送信待ちを戻すと、古い依頼は保留せずに外して知らせを残し、後ろの指示を送る
  assert.equal((await queue(worker.id, [{ op: "set_paused", paused: false }])).status, 200);
  await until(async () => provider.prompts.at(-1) === "後ろの指示" && !(await isBusy(t, worker.id)));
  assert.equal(provider.prompts.some((p) => p.includes("続けて")), false);
  assert.deepEqual((await liveOf(t, worker.id)).queue.messages, []);
  assert.ok((await noticesOf(t, worker.id)).includes("0001 の古い依頼を、送信待ちから外しました"));
  await untilIdle({ call }, worker.id);
});

test("いまの依頼を送信待ちから消すと、作業を頼まれたチャットが空になってロックが外れ、知らせを出し直す（状態はそのまま）。古い依頼を消しても外れない", async () => {
  const t = setupRequests();
  const { bus, call, provider, projectId, detail, lockNow, startChat, numbers, chat, send, queue, implementing } = t;
  await implementing();
  const a = chat("A");
  const b = chat("B");
  const events: BusEvent[] = [];
  onTestFinished(bus.subscribe((e) => void events.push(e)));
  const published = () => events.filter((e) => e.type === "tasks" && e.project_id === projectId && e.number === 1).length;

  const releaseA = provider.hold();
  assert.equal((await send(a.id, "A の作業")).status, 200);
  await until(() => provider.prompts.at(-1) === "A の作業");
  assert.equal((await startChat({ chat_id: a.id, text: "続けて", kind: "continue" })).body.result, "queued");
  await until(async () => (await lockNow())?.kind === "queued");
  const current = (await liveOf(t, a.id)).queue.messages[0]!;
  const before = published();
  assert.equal((await queue(a.id, [{ op: "remove", ids: [current.id] }])).status, 200);
  assert.ok(published() > before);
  const released = (await detail()).task;
  assert.deepEqual([released.state, released.worker_chat_id, released.lock, numbers()], ["implementing", null, null, { last: 1, current: null }]);
  releaseA();
  await untilIdle({ call }, a.id);

  // A の送信待ちに古い依頼を残したまま B に頼み直す。A の古い依頼を消しても、B のロックと作業を頼まれたチャットは変えない
  const releaseA2 = provider.hold();
  assert.equal((await send(a.id, "A の作業 2")).status, 200);
  await until(() => provider.prompts.at(-1) === "A の作業 2");
  assert.equal((await startChat({ chat_id: a.id, text: "続けて", kind: "continue" })).body.result, "queued");
  assert.equal((await queue(a.id, [{ op: "set_paused", paused: true }])).status, 200);
  releaseA2();
  await until(async () => !(await isBusy(t, a.id)) && (await lockNow()) === null);
  const releaseB = provider.hold();
  assert.equal((await startChat({ chat_id: b.id, text: "続けて", kind: "continue" })).body.result, "sent");
  await until(async () => (await lockNow())?.chat_id === b.id);
  assert.deepEqual(numbers(), { last: 3, current: 3 });
  const old = (await liveOf(t, a.id)).queue.messages[0]!;
  assert.equal((await queue(a.id, [{ op: "remove", ids: [old.id] }])).status, 200);
  assert.deepEqual([(await detail()).task.worker_chat_id, (await lockNow())?.kind, numbers()], [b.id, "busy", { last: 3, current: 3 }]);
  releaseB();
  await untilIdle({ call }, b.id);
});

test("作業を頼まれたチャットの送信待ちに古い依頼しかなければ、作業中でも「送信待ちから消すと移せます」と出さない（消してもロックは外れない）", async () => {
  const t = setupRequests();
  const { call, provider, detail, lockNow, patch, startChat, numbers, chat, send, queue, implementing } = t;
  await implementing();
  const worker = chat("実装");
  const releaseFirst = provider.hold();
  assert.equal((await send(worker.id, "先の作業")).status, 200);
  await until(() => provider.prompts.at(-1) === "先の作業");
  assert.equal((await startChat({ chat_id: worker.id, text: "続けて", kind: "continue" })).body.result, "queued");
  await until(async () => (await lockNow())?.kind === "queued");
  assert.equal((await queue(worker.id, [{ op: "set_paused", paused: true }])).status, 200);
  releaseFirst();
  await until(async () => !(await isBusy(t, worker.id)) && (await lockNow()) === null);

  // 知らせのボタンで青の状態へ移すと、作業を頼まれたチャットはそのままで、いまの番号だけ消える
  assert.equal((await patch({ state: "impl_step_writing", via: "notice" })).status, 200);
  assert.deepEqual([(await detail()).task.worker_chat_id, numbers()], [worker.id, { last: 1, current: null }]);
  const releaseNext = provider.hold();
  assert.equal((await send(worker.id, "次の作業")).status, 200);
  await until(() => provider.prompts.at(-1) === "次の作業");
  await until(async () => (await lockNow())?.kind === "busy");
  const old = (await liveOf(t, worker.id)).queue.messages[0]!;
  assert.equal((await queue(worker.id, [{ op: "remove", ids: [old.id] }])).status, 200);
  assert.deepEqual([(await detail()).task.worker_chat_id, (await lockNow())?.kind], [worker.id, "busy"]);
  releaseNext();
  await untilIdle({ call }, worker.id);
});

test("番号のない古い印（実装後レビューの依頼だけに付けていた印）が送信待ちに残っていたら、送る直前に古い依頼として外す", async () => {
  const t = setupRequests();
  const { call, provider, projectId, runner, chat, implementing } = t;
  await implementing();
  const target = chat("前の依頼");
  const legacy = { kind: "task_review", label: "タスク 0001 のレビュー", payload: { project_id: projectId, task_number: 1 } };
  assert.equal((await runner.message(target.id, { text: "前のレビュー", when: "later", hold: true }, { gate: legacy })).result, "queued");
  await runner.queueSend(target.id, { mode: "in_order" });
  await until(async () => (await liveOf(t, target.id)).queue.messages.length === 0 && !(await isBusy(t, target.id)));
  assert.equal(provider.prompts.some((p) => p.includes("前のレビュー")), false);
  assert.ok((await noticesOf(t, target.id)).includes("0001 の古い依頼を、送信待ちから外しました"));
  await untilIdle({ call }, target.id);
});

test("印の行 ID が違う依頼（消して取り込み直す前の行の依頼）と、行 ID のない前の印は、番号・依頼の番号・状態が合っても古い依頼として外し、消してもいまの作業を頼まれたチャットを空にしない", async () => {
  const t = setupRequests();
  const { call, provider, projectId, runner, detail, startChat, numbers, taskId, chat, queue, implementing } = t;
  await implementing();
  const worker = chat("実装");
  assert.equal((await startChat({ chat_id: worker.id, text: "続けて", kind: "continue" })).status, 200);
  await untilIdle({ call }, worker.id);
  assert.deepEqual([numbers(), (await detail()).task.worker_chat_id], [{ last: 1, current: 1 }, worker.id]);

  // 同じ番号の前の行の依頼 #1（新しい行も #1 から振り直すので、番号だけなら同じになる）と、行 ID を入れる前の形の印
  const mark = { project_id: projectId, task_number: 1, request_number: 1, state: "implementing" };
  const gate = (payload: Record<string, unknown>) => ({ gate: { kind: "task_request", label: "タスク 0001 の依頼", payload } });
  const target = chat("前の依頼");
  assert.equal((await runner.message(target.id, { text: "前の行の依頼", when: "later", hold: true }, gate({ ...mark, task_id: taskId() + 100 }))).result, "queued");
  assert.equal((await runner.message(target.id, { text: "前の形の依頼", when: "later", hold: true }, gate(mark))).result, "queued");
  // 送信待ちから消しても、いまのタスクの依頼ではないので外れない
  const [older] = (await liveOf(t, target.id)).queue.messages;
  assert.equal((await queue(target.id, [{ op: "remove", ids: [older!.id] }])).status, 200);
  assert.deepEqual([numbers(), (await detail()).task.worker_chat_id], [{ last: 1, current: 1 }, worker.id]);
  // 送る直前に、古い依頼として外す
  assert.equal((await runner.message(target.id, { text: "前の行の依頼", when: "later", hold: true }, gate({ ...mark, task_id: taskId() + 100 }))).result, "queued");
  await runner.queueSend(target.id, { mode: "in_order" });
  await until(async () => (await liveOf(t, target.id)).queue.messages.length === 0 && !(await isBusy(t, target.id)));
  assert.equal(
    provider.prompts.some((p) => p.includes("前の行の依頼") || p.includes("前の形の依頼")),
    false,
  );
  assert.ok((await noticesOf(t, target.id)).includes("0001 の古い依頼を、送信待ちから外しました"));
  await untilIdle({ call }, target.id);
});
