// AI のツール: ロック中は、作業を頼まれたチャットとその子孫の外の AI（ほかのプロジェクトのチャットも）の状態の移しと作業の書き込みを断り、頼まれたチャットと子孫の AI は通す。
// 外れていれば、外の AI の作業の書き込みで作業を頼まれたチャットが入れ替わる。青でない状態から青へ移した AI のチャットになり、青でない状態へ移すと空になる。
// 作業でない書き込みは断らず、作業を頼まれたチャットも変えない。人の道は routes.locks.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { isBusy } from "@/features/chat/core/testing";
import { setup, until, watchTools } from "@/app/core/testing/testServer";

function setupLockTools() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const tools = watchTools(t, t.mcpTools);
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const workerNow = async () => (await detail()).task.worker_chat_id;
  const patch = async (body: TaskPatch) => assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body })).status, 200);
  const addStep = async (text: string) =>
    ((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text } })).body as TaskDetail).steps.find((s) => s.text === text)!.id;
  /** チャット（parent を渡せばその子チャット）を作って送り、終わったらその作業の AI のツールを返す（同じチャットの次の作業でも、呼んだチャットは同じ） */
  const chatWithTools = async (title: string, opts: { parent?: number; projectId?: number } = {}) => {
    const chat = t.store.chats.create({ project_id: opts.projectId ?? projectId, provider: "claude", title, status: "completed", ...(opts.parent === undefined ? {} : { parent_chat_id: opts.parent }) });
    const before = t.provider.prompts.length;
    assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "x" } })).status, 200);
    await until(async () => t.provider.prompts.length > before && !(await isBusy(t, chat.id)));
    const servers = tools.lastTools();
    return { id: chat.id, call: (name: string, args: Record<string, unknown>) => tools.call(name, args, servers) };
  };
  /** タスクのルートを通らずに、そのチャットを作業中にする（返した関数で終える） */
  const keepBusy = async (chatId: number) => {
    const release = t.provider.hold();
    assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "作業" } })).status, 200);
    await until(async () => (await detail()).task.lock !== null);
    return async () => {
      release();
      await until(async () => !(await isBusy(t, chatId)) && (await detail()).task.lock === null);
    };
  };
  const create = async () => assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ロック" } })).status, 201);
  return { ...t, tools, projectId, detail, workerNow, patch, addStep, chatWithTools, keepBusy, create };
}

const REFUSED = /チャット「実装」で AI が作業中です（チャット ID \d+）。そのチャットとその子チャットの作業が終わるまで/;

test("ロック中は頼まれたチャットと子孫の外の AI（共通のチャットも）の移しと作業の書き込みを断り、頼まれたチャットと子孫の AI は通す。作業でない書き込みは断らない。外れると外の AI の作業の書き込みで入れ替わる", async () => {
  const { store, detail, workerNow, patch, addStep, chatWithTools, keepBusy, create } = setupLockTools();
  await create();
  const first = await addStep("作る");
  await patch({ state: "impl_waiting", via: "menu" });
  const worker = await chatWithTools("実装");
  const child = await chatWithTools("子", { parent: worker.id });
  const outside = await chatWithTools("ほか");
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const fromCommon = await chatWithTools("共通", { projectId: common.id });

  // 青でない状態から青へ移した AI のチャットが、作業を頼まれたチャットになる
  await worker.call("edit_task", { kind: "state", number: 1, state: "impl_step_writing" });
  assert.equal(await workerNow(), worker.id);
  const finish = await keepBusy(worker.id);
  await assert.rejects(outside.call("edit_task", { kind: "state", number: 1, state: "implementing" }), REFUSED);
  await assert.rejects(outside.call("edit_task", { kind: "add_step", number: 1, text: "外から" }), REFUSED);
  await assert.rejects(fromCommon.call("edit_task", { kind: "add_step", number: 1, text: "共通から", project: "p" }), REFUSED);
  // 作業でない書き込み（名前）は断らず、作業を頼まれたチャットも変えない
  assert.match(await outside.call("edit_task", { kind: "rename", number: 1, name: "改名" }), /名前を「改名」に変えました/);

  // 頼まれたチャットと子孫の AI（子チャット・作業を頼まれたチャット自身）は、ロック中でも書け・移せて、作業を頼まれたチャットは替わらない
  assert.match(await child.call("edit_task", { kind: "add_step", number: 1, text: "子が足す" }), /ステップ「子が足す」/);
  await child.call("edit_task", { kind: "state", number: 1, state: "implementing" });
  await worker.call("check_step", { number: 1, step_id: first });
  assert.deepEqual([(await detail()).task.state, await workerNow()], ["implementing", worker.id]);
  const second = (await detail()).steps.find((s) => s.text === "子が足す")!.id;
  await assert.rejects(outside.call("check_step", { number: 1, step_id: second }), REFUSED);
  assert.deepEqual(
    (await detail()).steps.map((s) => [s.text, s.checked_at !== null]),
    [
      ["作る", true],
      ["子が足す", false],
    ],
  );

  // 外れたら、外の AI の作業の書き込み（実装中のチェック）で入れ替わる。作業でない書き込み（実装中のステップを足す）では替わらない
  await finish();
  await outside.call("check_step", { number: 1, step_id: second });
  assert.equal(await workerNow(), outside.id);
  await worker.call("edit_task", { kind: "add_step", number: 1, text: "あとから" });
  assert.equal(await workerNow(), outside.id);
});

test("レビューを中断して青の状態へ移しても頼まれたチャットの子孫の AI なら替えず（状態の履歴は 2 行）、外れていれば外の AI の青への移しで入れ替わり、青でない状態へ移すと空になる。空の青では AI の作業の書き込みで決まる", async () => {
  const { detail, workerNow, patch, addStep, chatWithTools, keepBusy, create } = setupLockTools();
  await create();
  const step = await addStep("作る");
  await patch({ state: "impl_waiting", via: "menu" });
  await patch({ state: "implementing", via: "start" });
  await patch({ state: "impl_review_waiting", via: "menu" });
  const worker = await chatWithTools("実装");
  const child = await chatWithTools("子", { parent: worker.id });
  const outside = await chatWithTools("ほか");

  await worker.call("edit_task", { kind: "state", number: 1, state: "impl_reviewing" });
  await worker.call("edit_task", { kind: "add_finding", number: 1, title: "直す" });
  assert.deepEqual([(await detail()).task.review_started, await workerNow()], [true, worker.id]);
  // 作業を頼まれたチャットが作業中でも、子チャットの AI は中断して移せる
  const finish = await keepBusy(worker.id);
  await assert.rejects(outside.call("edit_task", { kind: "state", number: 1, state: "implementing" }), REFUSED);
  await child.call("edit_task", { kind: "state", number: 1, state: "implementing" });
  const d = await detail();
  assert.deepEqual([d.task.state, d.task.worker_chat_id], ["implementing", worker.id]);
  assert.deepEqual(
    d.events.flatMap((e) => (e.detail.kind === "state" ? [`${e.detail.from}→${e.detail.to}`] : [])).slice(-2),
    ["impl_reviewing→impl_review_waiting", "impl_review_waiting→implementing"],
  );
  await finish();

  // 外れていれば、外の AI が青のあいだで移すと入れ替わる
  await outside.call("edit_task", { kind: "state", number: 1, state: "impl_review_fixing" });
  assert.equal(await workerNow(), outside.id);
  // 青でない状態へ移すと（頼まれたチャットと子孫の AI でも）空になる
  await outside.call("edit_task", { kind: "state", number: 1, state: "impl_review_waiting" });
  assert.equal(await workerNow(), null);
  // 人が知らせのボタンで青へ移しても決まらず、空の青の状態で AI が作業の書き込みをすると、その AI のチャットになる
  await patch({ state: "implementing", via: "notice" });
  assert.equal(await workerNow(), null);
  await child.call("check_step", { number: 1, step_id: step });
  assert.equal(await workerNow(), child.id);
});

test("設計中を指定し直す: 作業を頼まれたチャットと子孫ならそのまま、外の AI ならロック中は断り、外れていればそのチャットに替わる。作業の書き込みのある状態の指定し直しでは替わらない", async () => {
  const { detail, workerNow, patch, chatWithTools, keepBusy, create } = setupLockTools();
  await create();
  await patch({ state: "impl_waiting", via: "menu" });
  const worker = await chatWithTools("設計");
  const child = await chatWithTools("子", { parent: worker.id });
  const outside = await chatWithTools("ほか");
  const again = { kind: "state", number: 1, state: "design_writing" };

  await worker.call("edit_task", again);
  assert.deepEqual([(await detail()).task.state, await workerNow()], ["design_writing", worker.id]);
  const events = (await detail()).events.length;
  const finish = await keepBusy(worker.id);
  assert.match(await child.call("edit_task", again), /は、もう設計中です。$/);
  await assert.rejects(outside.call("edit_task", again), /チャット「設計」で AI が作業中です/);
  await finish();
  assert.equal(await workerNow(), worker.id);

  assert.match(await outside.call("edit_task", again), /は、もう設計中です。このチャットで続きを始めます。$/);
  assert.equal(await workerNow(), outside.id);
  // 状態は移していないので、移した記録は増えない
  assert.equal((await detail()).events.length, events);

  // 実装中は、チェックなどの作業の書き込みで替わるので、指定し直しただけでは替えない
  await outside.call("edit_task", { kind: "state", number: 1, state: "implementing" });
  assert.match(await worker.call("edit_task", { kind: "state", number: 1, state: "implementing" }), /は、もう実装中です。$/);
  assert.equal(await workerNow(), outside.id);
});

test("共通のチャットから設計中を指定し直す: 状態を移すときと同じ承認を通し、断られたら替えず、待つ間にほかの状態へ移っていたら替えずに伝える。替わったあとは聞かない", async () => {
  const { store, tools, projectId, detail, workerNow, patch, chatWithTools, create } = setupLockTools();
  await create();
  await patch({ state: "impl_waiting", via: "menu" });
  const worker = await chatWithTools("設計");
  await worker.call("edit_task", { kind: "state", number: 1, state: "design_writing" });
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const fromCommon = await chatWithTools("共通", { projectId: common.id });
  const again = () => fromCommon.call("edit_task", { kind: "state", number: 1, state: "design_writing", project: projectId });

  const asked = tools.asked.length;
  tools.answer(() => ({ action: "deny", message: "やめて" }));
  await assert.rejects(again(), /利用者が断りました: やめて/);
  assert.deepEqual([tools.asked.length, await workerNow()], [asked + 1, worker.id]);

  // 承認を待つあいだに、人が実装中へ移した（青の状態でも、実装の作業は取らない）
  tools.answer(async () => {
    await patch({ state: "design_checking", via: "menu" });
    await patch({ state: "implementing", via: "notice" });
    return { action: "allow" };
  });
  assert.match(await again(), /承認を待つ間に、.*は実装中に移りました。始める前に利用者に確かめてください/);
  assert.deepEqual([(await detail()).task.state, await workerNow()], ["implementing", null]);

  await patch({ state: "impl_waiting", via: "menu" });
  await worker.call("edit_task", { kind: "state", number: 1, state: "design_writing" });
  tools.answer(() => ({ action: "allow" }));
  assert.match(await again(), /このチャットで続きを始めます/);
  assert.equal(await workerNow(), fromCommon.id);

  // 作業を頼まれたチャットになったあとは、そのチャットも子孫も、承認を聞かずに同じ返事だけを返す（共通のチャットなので、書き込めば承認が出る）
  const fromChild = await chatWithTools("共通の子", { projectId: common.id, parent: fromCommon.id });
  const before = tools.asked.length;
  tools.answer(() => ({ action: "deny", message: "聞かないはず" }));
  assert.match(await again(), /は、もう設計中です。$/);
  assert.match(await fromChild.call("edit_task", { kind: "state", number: 1, state: "design_writing", project: projectId }), /は、もう設計中です。$/);
  assert.deepEqual([tools.asked.length, await workerNow()], [before, fromCommon.id]);
});
