// API のテスト: タスクの止まり方（TaskDetail の stall。青の状態で、作業を頼まれたチャットとその子孫が作業していないあいだの待ち）と、
// 待ちが変わったときの SSE の送り直し。選ぶ順は stallModel.test.ts
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { isBusy } from "@/features/chat/core/testing";
import { errorOf, setup, until } from "@/app/core/testing/testServer";

function setupStall() {
  const t = setup({ features: ["tasks", "queue"] });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const stall = async () => (await detail()).stall;
  const patch = async (body: TaskPatch) => {
    const res = await t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
    assert.equal(res.status, 200, errorOf(res));
  };
  const chat = (title: string, parent?: number) =>
    t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) });
  const send = async (chatId: number, text: string) => {
    const res = await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
    assert.equal(res.status, 200, errorOf(res));
  };
  const setPaused = async (chatId: number, paused: boolean) => {
    const res = await t.api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "set_paused", paused }] } });
    assert.equal(res.status, 200, errorOf(res));
  };
  /** ステップを 1 つ書いて実装中にし、［続ける］をそのチャットで頼む */
  const askContinue = async (chatId: number) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body: { chat_id: chatId, text: "続けて", kind: "continue" } });
    assert.equal(res.status, 200, errorOf(res));
  };
  const implementing = async () => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "止まり方" } })).status, 201);
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
    await patch({ state: "impl_waiting", via: "menu" });
    await patch({ state: "implementing", via: "start" });
  };
  /** 出し直した tasks の数 */
  const watchTasks = () => {
    const seen = { count: 0 };
    onTestFinished(
      t.k.bus.subscribe((e: BusEvent) => {
        if (e.type === "tasks" && e.number === 1) seen.count++;
      }),
    );
    return seen;
  };
  return { ...t, detail, stall, patch, chat, send, setPaused, askContinue, implementing, watchTasks };
}

test("使用枠の上限で止まると、枠の戻る時刻（聞く時刻の余裕を足さない）を出し、知らせを出し直す。作業中と、人の番の状態では出さない", async () => {
  const t = setupStall();
  await t.implementing();
  assert.equal(await t.stall(), null);
  const worker = t.chat("実装");
  const resetsAt = new Date(Date.now() + 3_600_000).toISOString();
  t.provider.usageLimits = [resetsAt];
  const release = t.provider.hold();
  await t.askContinue(worker.id);
  await until(async () => (await t.detail()).task.lock !== null);
  assert.equal(await t.stall(), null);
  const seen = t.watchTasks();
  release();
  await until(async () => (await t.stall()) !== null);
  assert.deepEqual(await t.stall(), { kind: "resume", chat: { id: worker.id, name: "実装" }, wait: { kind: "usage_limit", resets_at: resetsAt }, request_queued: false });
  assert.equal((await t.detail()).task.lock, null);
  assert.ok(seen.count > 0);

  await t.patch({ state: "impl_review_waiting", via: "menu" });
  assert.equal(await t.stall(), null);
});

test("通信の切断は子チャットの待ちも出し、つながると消える。枠が戻って続けるかを聞いている待ちが、通信の待ちより先に出る", async () => {
  const t = setupStall();
  await t.implementing();
  const worker = t.chat("実装");
  const child = t.chat("子", worker.id);
  await t.askContinue(worker.id);
  await until(async () => !(await isBusy(t, worker.id)));
  assert.equal(await t.stall(), null);

  t.network.online = false;
  t.provider.networkFailures = 1;
  await t.send(child.id, "子の作業");
  await until(async () => (await t.stall()) !== null);
  assert.deepEqual(await t.stall(), { kind: "resume", chat: { id: child.id, name: "子" }, wait: { kind: "reconnect" }, request_queued: false });

  t.provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  await t.send(worker.id, "続き");
  await until(() => t.approvals.list({ chatId: worker.id }).length === 1);
  assert.deepEqual(await t.stall(), { kind: "resume", chat: { id: worker.id, name: "実装" }, wait: { kind: "asking" }, request_queued: false });
  // ロックは前もあともなく、止まり方だけが変わる（ロックの変化に紛れず、出し直しを確かめる）
  const only = t.watchTasks();
  t.runner.dropWaiting(worker.id);
  await until(() => only.count > 0);
  assert.deepEqual([(await t.stall())?.chat.id, (await t.detail()).task.lock], [child.id, null]);

  const seen = t.watchTasks();
  t.network.online = true;
  await until(async () => (await t.stall()) === null && !(await isBusy(t, child.id)));
  assert.ok(seen.count > 0);
});

test("いまの依頼が送信待ちに残ったまま作業が終わると、待っている理由を出す。送られて枠の上限で止まれば、再開の待ちに替わる", async () => {
  const t = setupStall();
  await t.implementing();
  const worker = t.chat("実装");
  const release = t.provider.hold();
  await t.send(worker.id, "先の作業");
  await until(() => t.provider.prompts.at(-1) === "先の作業");
  await t.askContinue(worker.id);
  assert.equal((await t.detail()).task.lock?.kind, "queued");
  await t.setPaused(worker.id, true);
  release();
  await until(async () => !(await isBusy(t, worker.id)));
  assert.deepEqual(await t.stall(), { kind: "queue", chat: { id: worker.id, name: "実装" }, reason: "paused" });

  // 送信待ちを戻すと依頼が送られ、枠の上限で止まる。送信待ちに依頼は残っていない
  const resetsAt = new Date(Date.now() + 3_600_000).toISOString();
  t.provider.usageLimits = [resetsAt];
  await t.setPaused(worker.id, false);
  await until(async () => (await t.stall())?.kind === "resume");
  assert.deepEqual(await t.stall(), { kind: "resume", chat: { id: worker.id, name: "実装" }, wait: { kind: "usage_limit", resets_at: resetsAt }, request_queued: false });
});

test("先の作業が使用枠の上限で止まり、いまの依頼がその後ろに残っていれば、再開の待ちに依頼が残っていることを添える", async () => {
  const t = setupStall();
  await t.implementing();
  const worker = t.chat("実装");
  const resetsAt = new Date(Date.now() + 3_600_000).toISOString();
  t.provider.usageLimits = [resetsAt];
  const release = t.provider.hold();
  await t.send(worker.id, "先の作業");
  await until(() => t.provider.prompts.at(-1) === "先の作業");
  await t.askContinue(worker.id);
  release();
  await until(async () => (await t.stall()) !== null);
  assert.deepEqual(await t.stall(), { kind: "resume", chat: { id: worker.id, name: "実装" }, wait: { kind: "usage_limit", resets_at: resetsAt }, request_queued: true });
});
