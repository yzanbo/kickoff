// API のテスト: 作業を頼まれたチャットを外すとき（つながりを外した・つなぎ替えた・ほかのプロジェクトへ移した・ほかのタスクの作業を頼まれたチャットになった）。
// そのチャットか子孫が作業を頼まれたチャットなら、前のタスクから外す（ロックが外れる）。入れ替える前のロックの見直しと止まった作業は workerEdits.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { untilIdle } from "@/features/chat/core/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupRelease() {
  const t = setup({ features: ["tasks", "childChats", "queue"] });
  const projectId = t.project.id;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  /** 作業を頼まれたチャット（なければ null） */
  const worker = async (number: number) => (await detail(number)).task.worker_chat_id;
  const patch = (number: number, body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const chat = (title: string, parent?: number) =>
    t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) });
  const link = (number: number, chatId: number, relink?: boolean) =>
    t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: relink === undefined ? { chat_id: chatId } : { chat_id: chatId, relink } });
  const unlink = (number: number, chatId: number) => t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId } });
  /** 実装中のタスク（ステップ 1 つ。作業を頼まれたチャットはまだない） */
  const implementing = async (name: string): Promise<number> => {
    const number = (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } })).status, 201);
    assert.equal((await patch(number, { state: "impl_waiting", via: "menu" })).status, 200);
    assert.equal((await patch(number, { state: "implementing", via: "start" })).status, 200);
    return number;
  };
  /** 実装中の［続ける］をいまあるチャットで頼み（つないで、作業を頼まれたチャットにする）、作業が終わるまで待つ（青のまま置いたタスクの場面） */
  const askContinue = async (number: number, chatId: number) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params: { projectId, number }, body: { chat_id: chatId, text: "続けて", kind: "continue" } });
    assert.equal(res.status, 200, errorOf(res));
    await untilIdle({ call: t.call }, chatId);
    assert.deepEqual([(await detail(number)).task.state, await worker(number)], ["implementing", chatId]);
  };
  return { ...t, projectId, detail, worker, chat, link, unlink, implementing, askContinue };
}

test("つながりを外すと、そのチャットか子孫が作業を頼まれたチャットなら外す（ほかのチャットを外しても変えない）", async () => {
  const { k, projectId, worker, chat, link, unlink, implementing, askContinue } = setupRelease();
  const n = await implementing("外す");
  const used = chat("使い回す");
  const other = chat("ほか");
  assert.equal((await link(n, used.id)).status, 201);
  await askContinue(n, used.id);
  assert.equal((await link(n, other.id)).status, 201);
  assert.equal((await unlink(n, other.id)).status, 200);
  assert.equal(await worker(n), used.id);
  assert.equal((await unlink(n, used.id)).status, 200);
  assert.equal(await worker(n), null);

  // 子孫が作業を頼まれたチャットのときも（子チャットは親と同じタスクにつながり、親を外すと一緒に外れる）
  const parent = chat("親");
  const child = chat("子", parent.id);
  assert.equal((await link(n, parent.id)).status, 201);
  // 子チャットの AI が作業の書き込みをして、作業を頼まれたチャットになった場面（AI のツールの道は tools.locks.test.ts）
  k.db.prepare("UPDATE tasks SET worker_chat_id = ?, worker_chat_at = '2026-12-01T00:00:00.000Z' WHERE project_id = ? AND number = ?").run(child.id, projectId, n);
  assert.equal(await worker(n), child.id);
  assert.equal((await unlink(n, parent.id)).status, 200);
  assert.equal(await worker(n), null);
});

test("ほかのタスクにつなぐ（つなぎ替える）と前のタスクから外し、ほかのプロジェクトへ移すと外す（どちらも、前のタスクにつないでいなくても）", async () => {
  const { api, store, worker, chat, link, implementing, askContinue } = setupRelease();
  const first = await implementing("前");
  const second = await implementing("次");
  // ［続ける］で頼んだだけ（つないでいない）チャットを、ほかのタスクにつなぐ
  const asked = chat("頼んだだけ");
  await askContinue(first, asked.id);
  assert.equal((await link(second, asked.id)).status, 201);
  // つないだだけでは、次のタスクの作業を頼まれたチャットにはならない（頼むか、AI が作業の書き込みをしたときに決まる）
  assert.deepEqual([await worker(first), await worker(second)], [null, null]);

  // つないで頼んだチャットを、つなぎ替える
  const linked = chat("つないだ");
  assert.equal((await link(first, linked.id)).status, 201);
  await askContinue(first, linked.id);
  assert.equal((await link(second, linked.id, true)).status, 201);
  assert.equal(await worker(first), null);

  const moving = chat("移す");
  await askContinue(second, moving.id);
  const elsewhere = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId: moving.id }, body: { project_id: elsewhere.id } })).status, 200);
  assert.equal(await worker(second), null);
});

test("ほかのタスクの作業を頼まれたチャットになったら、前のタスクから外す（1 つのチャットが作業を頼まれるのは 1 つのタスクだけ）", async () => {
  const { worker, chat, implementing, askContinue } = setupRelease();
  const first = await implementing("前");
  const second = await implementing("次");
  const used = chat("使い回す");
  await askContinue(first, used.id);
  await askContinue(second, used.id);
  assert.deepEqual([await worker(first), await worker(second)], [null, used.id]);
});
