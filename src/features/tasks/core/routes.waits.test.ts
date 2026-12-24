// API のテスト: 完了待ちを付ける・外す・理由を直す（差分の保存・断るもの・記録・控え）と、相手が変わったときに待つ側のタスクとチャットを知らせ直すこと。
// 「✓ 待ちが終わりました」は routes.waitsEnded.test.ts、控えからの取り込みは routes.importWaits.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { Chat } from "@shared/chat/types";
import type { TaskState } from "@shared/chat/chatTask";
import type { BusEvent } from "@shared/foundation/contract";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { TaskDetail } from "@shared/tasks/types";
import type { TaskWaitsBody } from "@shared/tasks/waits";
import { untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

function setupWaits() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const params = (number: number) => ({ projectId, number });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: params(number) })).body as TaskDetail;
  const save = (number: number, body: Partial<TaskWaitsBody>) => t.api("POST /api/projects/:projectId/tasks/:number/waits", { params: params(number), body: { add: [], remove: [], reasons: [], ...body } });
  const move = async (number: number, state: TaskState) => assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: params(number), body: { state, via: "menu" } })).status, 200);
  const waits = async (number: number) => (await detail(number)).task.waits.map((w) => [w.number, w.name, w.state, w.reason]);
  /** タスクを 1 から順に作る */
  const tasks = async (...names: string[]) => {
    for (const name of names) assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).status, 201);
  };
  /** そのタスクにつないだチャット */
  const linkedChat = async (number: number) => {
    const chat = t.store.chats.create({ project_id: projectId, provider: "claude", title: `チャット${number}`, status: "completed" });
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: params(number), body: { chat_id: chat.id } })).status, 201);
    return chat.id;
  };
  /** work の間に届いた知らせのうち、タスク number のもの（一覧ごとの知らせ null も）と、チャット chatId の待ち */
  const heard = async (number: number, chatId: number, work: () => Promise<unknown>) => {
    const events: BusEvent[] = [];
    const stop = t.bus.subscribe((e) => void events.push(e));
    onTestFinished(stop);
    const chatEvents = () => events.flatMap((e) => (e.type === "chat" && "chat" in e && (e.chat as Chat).id === chatId ? [(e.chat as Chat).task?.waits?.map((w) => [w.number, w.name, w.state])] : []));
    await work();
    // ノートの操作からは、控えを書いたあとで知らせる（操作の応答は待たない）
    await until(() => chatEvents().length > 0);
    stop();
    const chats = chatEvents();
    return { task: events.some((e) => e.type === "tasks" && (e.number === number || e.number === null)), waits: chats.at(-1) };
  };
  return { ...t, projectId, root, params, detail, save, move, waits, tasks, linkedChat, heard };
}

test("付ける・理由だけ直す・外す: 状態は変わらず、相手の番号の順に並ぶ。記録に残り、控えにも書く", async () => {
  const { tasks, save, waits, detail, root } = setupWaits();
  await tasks("待つ側", "相手 A", "相手 B");
  const added = await save(1, { add: [{ number: 3, reason: " 同じ画面 " }, { number: 2, reason: "" }] });
  assert.deepEqual([added.status, added.body.task.state], [200, "spec_writing"]);
  assert.deepEqual(await waits(1), [
    [2, "相手 A", "spec_writing", null],
    [3, "相手 B", "spec_writing", "同じ画面"],
  ]);
  const [a, b] = (await detail(1)).task.waits;
  await save(1, { reasons: [{ id: a!.id, reason: "先に入るため" }] });
  assert.deepEqual((await waits(1)).map((w) => w[3]), ["先に入るため", "同じ画面"]);
  const backup = JSON.parse(fs.readFileSync(path.join(root, "0001_待つ側", TASK_BACKUP_FILE), "utf8"));
  assert.deepEqual(backup.waits, [
    { number: 2, reason: "先に入るため", created_at: a!.created_at },
    { number: 3, reason: "同じ画面", created_at: b!.created_at },
  ]);

  await save(1, { remove: [b!.id] });
  assert.deepEqual((await waits(1)).map((w) => w[0]), [2]);
  assert.deepEqual(
    (await detail(1)).events.flatMap((e) => (e.detail.kind === "waits_added" || e.detail.kind === "waits_removed" ? [[e.actor, e.detail]] : [])),
    [
      ["user", { kind: "waits_added", waits: [{ number: 2, name: "相手 A" }, { number: 3, name: "相手 B" }] }],
      ["user", { kind: "waits_removed", waits: [{ number: 3, name: "相手 B" }] }],
    ],
  );
});

test("もう付いている相手を足すと、理由があるときだけ理由を直す（完了した相手でも断らない）", async () => {
  const { tasks, save, waits, detail, k } = setupWaits();
  await tasks("待つ側", "相手", "ほか");
  await save(1, { add: [{ number: 2, reason: "はじめ" }] });
  const id = (await detail(1)).task.waits[0]!.id;
  k.db.prepare("UPDATE tasks SET state = 'done' WHERE number = 2").run();
  await save(1, { add: [{ number: 2, reason: null }, { number: 3, reason: null }] });
  assert.deepEqual((await waits(1)).map((w) => [w[0], w[3]]), [[2, "はじめ"], [3, null]]);
  await save(1, { add: [{ number: 2, reason: "直した" }] });
  assert.deepEqual([(await waits(1))[0]![3], (await detail(1)).task.waits[0]!.id], ["直した", id]);
});

test("断るもの: 自分・完了・取消・ない番号・待ち合い・長すぎる理由。1 つでもだめなら、どれも変えない", async () => {
  const { tasks, save, waits, k } = setupWaits();
  await tasks("待つ側", "完了", "取消", "待っている", "間", "ふつう");
  k.db.exec("UPDATE tasks SET state = 'done' WHERE number = 2; UPDATE tasks SET state = 'cancelled' WHERE number = 3");
  await save(5, { add: [{ number: 1, reason: null }] });
  await save(4, { add: [{ number: 5, reason: null }] });
  const refused = async (number: number) => {
    const res = await save(1, { add: [{ number: 6, reason: null }, { number, reason: null }] });
    return [res.status, errorOf(res)];
  };
  assert.deepEqual(await refused(1), [400, "0001 は待てません: 自分自身は待てません"]);
  assert.deepEqual(await refused(2), [400, "0002 は待てません: もう完了しています"]);
  assert.deepEqual(await refused(3), [400, "0003 は待てません: 取消になっています"]);
  assert.deepEqual(await refused(99), [400, "0099 は待てません: タスクが見つかりません"]);
  assert.deepEqual(await refused(5), [400, "0005 は待てません: 0005 が 0001 を待つ記録が残っています"]);
  assert.deepEqual(await refused(4), [400, "0004 は待てません: 0004 → 0005 → 0001 の順に待つ記録が残っています"]);
  assert.equal((await save(1, { add: [{ number: 6, reason: "あ".repeat(201) }] })).status, 400);
  assert.deepEqual(await waits(1), []);
});

test("外された待ち: 外すのは何もせずに済み、理由を直すのは断る。同じ保存の中で外した相手は、付け直せる", async () => {
  const { tasks, save, waits, detail } = setupWaits();
  await tasks("待つ側", "相手");
  await save(1, { add: [{ number: 2, reason: null }] });
  const id = (await detail(1)).task.waits[0]!.id;
  await save(1, { remove: [id], add: [{ number: 2, reason: "付け直し" }] });
  assert.notEqual((await detail(1)).task.waits[0]!.id, id);
  assert.equal((await save(1, { remove: [id] })).status, 200);
  const gone = await save(1, { reasons: [{ id, reason: "書いた" }] });
  assert.equal(gone.status, 409);
  assert.match(errorOf(gone), /ほかで外されています/);
  assert.deepEqual((await waits(1)).map((w) => w[3]), ["付け直し"]);
});

test("完了・取消のタスクは外すだけ。作業中は断らない", async () => {
  const { tasks, save, waits, detail, linkedChat, k, params, api, provider, call } = setupWaits();
  await tasks("待つ側", "相手 A", "相手 B");
  await save(1, { add: [{ number: 2, reason: null }] });
  const id = (await detail(1)).task.waits[0]!.id;
  k.db.exec("UPDATE tasks SET state = 'cancelled' WHERE number = 1");
  assert.equal((await save(1, { add: [{ number: 3, reason: null }] })).status, 409);
  assert.equal((await save(1, { reasons: [{ id, reason: "x" }] })).status, 409);
  assert.equal((await save(1, { remove: [id] })).status, 200);
  assert.deepEqual(await waits(1), []);

  // AI の作業中（ロック）でも付けられる
  k.db.exec("UPDATE tasks SET state = 'impl_waiting' WHERE number = 1");
  const chatId = await linkedChat(1);
  const release = provider.hold();
  const started = await api("POST /api/projects/:projectId/tasks/:number/start-chat", { params: params(1), body: { chat_id: chatId, text: "実行して", kind: "execute" } });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal((await detail(1)).task.lock?.kind, "busy");
  assert.equal((await save(1, { add: [{ number: 3, reason: null }] })).status, 200);
  release();
  await untilIdle({ call }, chatId);
});

test("相手の変化を届ける: 状態・改名・外での改名・削除と取り込みで、待つ側のタスクとチャットの待ちが新しくなる", async () => {
  const { tasks, save, linkedChat, heard, move, api, params, projectId, root } = setupWaits();
  await tasks("待つ側", "相手");
  await save(1, { add: [{ number: 2, reason: null }] });
  const chatId = await linkedChat(1);
  const listen = (work: () => Promise<unknown>) => heard(1, chatId, work);

  assert.deepEqual(await listen(() => move(2, "impl_waiting")), { task: true, waits: [[2, "相手", "impl_waiting"]] });
  assert.deepEqual(await listen(() => api("PATCH /api/projects/:projectId/tasks/:number", { params: params(2), body: { name: "新しい名前" } })), { task: true, waits: [[2, "新しい名前", "impl_waiting"]] });
  fs.renameSync(path.join(root, "0002_新しい名前"), path.join(root, "0002_外で変えた"));
  assert.deepEqual(await listen(() => api("GET /api/projects/:projectId/tasks", { params: { projectId } })), { task: true, waits: [[2, "外で変えた", "impl_waiting"]] });

  const saved = path.join(root, "..", "控え");
  fs.cpSync(path.join(root, "0002_外で変えた"), saved, { recursive: true });
  assert.deepEqual(await listen(() => api("DELETE /api/projects/:projectId/tasks/:number", { params: params(2) })), { task: true, waits: [[2, null, null]] });
  fs.cpSync(saved, path.join(root, "0002_外で変えた"), { recursive: true });
  assert.deepEqual(await listen(() => api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0002_外で変えた"] } })), { task: true, waits: [[2, "外で変えた", "impl_waiting"]] });
});

test("ノートの一覧でフォルダの名前を変えたとき・AI が相手の状態を移したときも届く", async () => {
  const t = setupWaits();
  const { tasks, save, linkedChat, heard } = t;
  await tasks("待つ側", "相手");
  await save(1, { add: [{ number: 2, reason: null }] });
  const chatId = await linkedChat(1);
  const renamed = await heard(1, chatId, () => t.notes.files.move(t.project, "_tasks/0002_相手", "_tasks/0002_ノートで変えた", "user"));
  assert.deepEqual(renamed, { task: true, waits: [[2, "ノートで変えた", "spec_writing"]] });

  const other = await linkedChat(2);
  const tools = watchTools(t, t.mcpTools);
  assert.equal((await t.api("POST /api/chats/:chatId/messages", { params: { chatId: other }, body: { text: "x" } })).status, 200);
  await untilIdle(t, other);
  const moved = await heard(1, chatId, () => tools.call("edit_task", { kind: "state", number: 2, state: "implementing" }, tools.lastTools()));
  assert.deepEqual(moved, { task: true, waits: [[2, "ノートで変えた", "implementing"]] });
});
