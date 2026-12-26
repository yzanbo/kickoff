// API のテスト: Kickoff が自分でタスクのフォルダを動かすとき（名前を変える・取り込み）の控えと知らせ（1 回ずつ・途中で止まっても出しそびれない）と、
// ノートの一覧で動かしたときの知らせ。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { until } from "@/foundation/core/testing/until";
import { setup } from "@/app/core/testing/testServer";

function setupMoves() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  // 知らせは SSE と同じく配った時点で JSON にする（チャットに添えるタスクは JSON にするときに決まるため）
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(JSON.parse(JSON.stringify(e)) as BusEvent));
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const rename = (number: number, name: string) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { name } });
  /** タスクにつないだチャット */
  const linkedChat = async (number: number) => {
    const chat = t.store.chats.create({ project_id: projectId, provider: "claude", title: "つないだ", status: "completed" });
    await t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chat.id } });
    return chat;
  };
  /** 一覧の知らせ（tasks の number: null）の数 */
  const listed = () => events.filter((e) => e.type === "tasks" && e.number === null).length;
  /** そのタスクの知らせ（tasks の number）の数 */
  const taskNotices = (number: number) => events.filter((e) => e.type === "tasks" && e.number === number).length;
  /** 知らせ chat でそのチャットに添えたタスクの名前（古い順） */
  const chatTasks = (chatId: number) => events.flatMap((e) => (e.type === "chat" && e.chat.id === chatId ? [e.chat.task?.name ?? null] : []));
  const backupName = (folder: string) => (JSON.parse(fs.readFileSync(path.join(root, folder, ".kickoff-task.json"), "utf8")) as { name: string }).name;
  return { ...t, projectId, root, events, create, rename, linkedChat, listed, taskNotices, chatTasks, backupName };
}

test("名前を変えると、控え・タスクのチャットの知らせ・タスクと一覧の知らせは 1 回ずつ", async () => {
  const { events, create, rename, linkedChat, listed, taskNotices, chatTasks, backupName } = setupMoves();
  const n = await create("古い");
  const chat = await linkedChat(n);
  events.length = 0;
  assert.equal((await rename(n, "新しい")).status, 200);
  assert.deepEqual(chatTasks(chat.id), ["新しい"]);
  assert.equal(taskNotices(n), 1);
  assert.equal(listed(), 1);
  assert.equal(backupName("0001_新しい"), "新しい");
});

test("ノートの一覧でタスクのフォルダの名前を変えたときは、ノートの知らせから控え・タスクのチャット・タスクと一覧の知らせを出す", async () => {
  const { api, projectId, root, events, create, linkedChat, listed, taskNotices, chatTasks, backupName } = setupMoves();
  const n = await create("古い");
  const chat = await linkedChat(n);
  events.length = 0;
  await api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from: "_tasks/0001_古い", to: "_tasks/0001_外で" } });
  await until(() => fs.existsSync(path.join(root, "0001_外で", "_spec", "外で.md")) && backupName("0001_外で") === "外で");
  await until(() => chatTasks(chat.id).includes("外で"));
  assert.ok(taskNotices(n) >= 1);
  assert.ok(listed() >= 1);
});

test("行き先に同じ名前のフォルダか仕様書があれば、何も変えずに断る", async () => {
  const { root, events, create, rename, listed, taskNotices } = setupMoves();
  const n = await create("古い");
  const spec = path.join(root, "0001_古い", "_spec");
  events.length = 0;
  fs.mkdirSync(path.join(root, "0001_新しい"));
  assert.equal((await rename(n, "新しい")).status, 409);
  fs.writeFileSync(path.join(spec, "別の.md"), "");
  assert.equal((await rename(n, "別の")).status, 409);
  assert.deepEqual(fs.readdirSync(spec).sort(), ["別の.md", "古い.md"].sort());
  assert.deepEqual([listed(), taskNotices(n)], [0, 0]);
});

test("名前を変える途中で止まっても（フォルダを動かせない）、変わった分の一覧の知らせは出す", async () => {
  const { root, events, create, rename, listed, taskNotices } = setupMoves();
  const n = await create("古い");
  events.length = 0;
  fs.chmodSync(root, 0o500);
  onTestFinished(() => fs.chmodSync(root, 0o700));
  assert.notEqual((await rename(n, "新しい")).status, 200);
  // 仕様書だけ変わり、フォルダは変わらない（タスクの知らせ・控えは出さない）
  assert.equal(fs.existsSync(path.join(root, "0001_古い", "_spec", "新しい.md")), true);
  assert.equal(listed(), 1);
  assert.equal(taskNotices(n), 0);
});

test("濁点を分けた名前の仕様書も、一緒に変わる", async () => {
  const { root, create, rename } = setupMoves();
  const n = await create("ガイド");
  const spec = path.join(root, "0001_ガイド", "_spec");
  fs.renameSync(path.join(spec, "ガイド.md"), path.join(spec, "一時.md"));
  fs.renameSync(path.join(spec, "一時.md"), path.join(spec, "ガイド.md".normalize("NFD")));
  assert.equal((await rename(n, "手引き")).status, 200);
  assert.deepEqual(fs.readdirSync(path.join(root, "0001_手引き", "_spec")), ["手引き.md"]);
});

test("まとめて取り込むと、一覧の知らせは終わりに 1 回だけ（控えはどのタスクにも書く）", async () => {
  const { api, projectId, root, events, listed, backupName } = setupMoves();
  const folders = ["0081_【済】一", "0082_【済】二", "0083_【済】三"];
  for (const folder of folders) {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    fs.writeFileSync(path.join(root, folder, `${folder.slice(5)}.md`), "");
  }
  events.length = 0;
  const result = (await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders } })).body;
  assert.deepEqual(result, { imported: [81, 82, 83], failed: [], kept_backups: [], dropped_waits: [] });
  assert.equal(listed(), 1);
  assert.deepEqual(
    ["0081_一", "0082_二", "0083_三"].map(backupName),
    ["一", "二", "三"],
  );
});
