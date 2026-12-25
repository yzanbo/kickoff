// API のテスト: チャットに添える進み（作業を頼まれたチャットと先祖だけ・割合を出す状態だけ・タスクの一覧と同じ数）と、変わったときの知らせ
import assert from "node:assert/strict";
import { test } from "vitest";
import { progressOf } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskPatch } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

async function setupProgress() {
  const t = setup({ features: ["tasks", "childChats"] });
  const { api, store, k } = t;
  const projectId = t.project.id;
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(JSON.parse(JSON.stringify(e)) as BusEvent));
  const chat = (title: string, parent?: number) =>
    store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) }).id;
  const number = (await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "進み" } })).body.task.number as number;
  const params = { projectId, number };
  const patch = async (body: TaskPatch) => assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params, body })).status, 200);
  const step = async (text: string) => (await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text } })).body.steps.at(-1)!.id;
  const check = async (stepId: number) =>
    assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId }, body: { checked: true } })).status, 200);
  /** 作業を頼まれたチャットにする（AI のツールの道は tools.locks.test.ts） */
  const setWorker = (chatId: number | null) => k.db.prepare("UPDATE tasks SET worker_chat_id = ?, worker_chat_at = '2026-12-01T00:00:00.000Z' WHERE project_id = ? AND number = ?").run(chatId, projectId, number);
  /** チャットの応答に添えた進み（「深さ:済んだ数/全部」。なければ null） */
  const shown = async (chatId: number) => {
    const p = progressOf((await api("GET /api/chats/:chatId", { params: { chatId } })).body.chat as Chat);
    return p && `${p.depth}:${p.checked}/${p.total}`;
  };
  /** 知らせで配った、チャットごとの進み（「ID=済んだ数」。進みなしは「ID=-」） */
  const published = () => events.splice(0).flatMap((e) => (e.type === "chat" ? [`${e.chat.id}=${progressOf(e.chat)?.checked ?? "-"}`] : []));
  const [parent, other] = [chat("親"), chat("相談")];
  const child = chat("子", parent);
  for (const chatId of [parent, other]) await api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: chatId } });
  const [first] = [await step("作る"), await step("確かめる")];
  await patch({ state: "impl_waiting", via: "menu" });
  await patch({ state: "implementing", via: "start" });
  return { ...t, projectId, params, chat, patch, check, setWorker, shown, published, parent, child, other, first };
}

test("進み: 作業を頼まれたチャットとその先祖だけに、深さと一緒に添える。割合を出さない状態・頼まれたチャットの記録がないときは添えない", async () => {
  const { api, projectId, child, parent, other, first, check, setWorker, shown, patch } = await setupProgress();
  assert.deepEqual([await shown(parent), await shown(child)], [null, null]);
  setWorker(child);
  await check(first);
  assert.deepEqual([await shown(child), await shown(parent), await shown(other)], ["0:1/2", "1:1/2", null]);
  // 一覧で配るときも、名前はタスクの一覧の乗せた文と同じ
  const listed = (await api("GET /api/projects/:projectId/chats", { params: { projectId } })).body as Chat[];
  assert.equal(progressOf(listed.find((c) => c.id === child)!)?.name, "実装 1 のステップ");
  await patch({ state: "impl_review_waiting", via: "menu" });
  assert.deepEqual([await shown(child), await shown(parent)], [null, null]);
});

test("進み: つないでいないチャットが作業を頼まれても、どのチャットにも添えない", async () => {
  const { chat, parent, setWorker, shown } = await setupProgress();
  const stranger = chat("つないでいない");
  setWorker(stranger);
  assert.deepEqual([await shown(stranger), await shown(parent)], [null, null]);
});

test("進み: ステップにチェックを入れると、付けるチャットだけを新しい数で知らせ、親から外すと前の親の進みも消す", async () => {
  const { api, child, parent, other, first, check, setWorker, published, shown } = await setupProgress();
  setWorker(child);
  published();
  await check(first);
  const told = published();
  assert.ok(told.includes(`${child}=1`) && told.includes(`${parent}=1`), told.join(" "));
  assert.ok(!told.some((t) => t.startsWith(`${other}=`)), told.join(" "));
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null } })).status, 200);
  assert.ok(published().includes(`${parent}=-`));
  assert.deepEqual([await shown(child), await shown(parent)], [null, null]);
});

test("進み: 数はタスクの一覧の行と同じで、タスクをゴミ箱に入れると、付けていたチャットから消える", async () => {
  const { api, projectId, params, child, first, check, setWorker, shown, published } = await setupProgress();
  setWorker(child);
  await check(first);
  const row = async () => {
    const t = (await api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body.tasks[0]!;
    return `0:${t.steps_checked}/${t.steps_total}`;
  };
  assert.deepEqual([await shown(child), await row()], ["0:1/2", "0:1/2"]);
  published();
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params })).status, 204);
  assert.ok(published().includes(`${child}=-`));
  assert.equal(await shown(child), null);
});
