// 機能をまたぐ筋書き: 作業場所を移す予約があるチャットを、人がしまう・消す・移す（chat・workplaceMove・notes・tasks）。先に予約を取りやめ、取りやめたことで戻るもの（タスクの状態・新しいチャットの文）も戻す
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import type { BusEvent } from "@shared/foundation/contract";
import type { ClosingBody } from "@shared/tasks/closing";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { isBusy, untilIdle } from "@/features/chat/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";

const SLOW = 20_000;
const to = (branch: string): ReserveMoveBody => ({ to: { kind: "new", branch, base: null }, carry: false });

function prepare() {
  const t = setup({ features: ["workplaceMove", "terminal", "worktrees", "childChats", "queue", "notes", "settings", "trash", "tasks"] });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const task = { projectId, number: 1 };
  const chat = (title: string, extra: { parent_chat_id?: number; note_path?: string } = {}) => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...extra }).id;
  /** 作業中にして book で予約し、作業を止めて、予約が人の答えを待つようにする */
  const waiting = async (chatId: number, book: () => Promise<unknown> = () => t.runner.reserveMove(chatId, to(`feat/${chatId}`), () => ({ text: "続けて" }))) => {
    t.provider.hold();
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "先の作業" } });
    await until(() => isBusy(t, chatId));
    await book();
    t.runner.cancel(chatId);
    await until(() => t.runner.reservationOf(chatId)?.move.wait === "stopped");
  };
  const archive = (chatId: number, cancel = true) => t.api("PATCH /api/chats/:chatId", { params: { chatId }, body: { archived: true, ...(cancel ? { cancel_reservations: true } : {}) } });
  const remove = (chatId: number) => t.api("DELETE /api/chats/:chatId", { params: { chatId }, query: { cancel_reservations: "1" } });
  const reserved = async () => (await t.api("GET /api/reservations")).body.chat_ids;
  const createNote = async (file: string) => assert.equal((await t.api("POST /api/projects/:projectId/notes", { params: { projectId }, body: { path: file, content: file } })).status, 201);
  const taskState = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: task })).body.task.state;
  /** 実装待ちのタスク 1 を、chatId に予約して頼む */
  const askTask = async (chatId: number) => {
    await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "作業" } });
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: task, body: { text: "作る" } });
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: task, body: { state: "impl_waiting", via: "menu" } })).status, 200);
    await waiting(chatId, async () => {
      const res = await t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params: task, body: { chat_id: chatId, text: "実装して", kind: "execute", move: to("task/0001") } });
      assert.equal(res.status, 200, errorOf(res));
    });
  };
  const close = (body: Partial<ClosingBody>) =>
    t.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params: task, body: { to: "cancelled", picks: [], chat_action: "keep", counted: { remotes: [], merged: [] }, window_id: null, ...body } });
  return { ...t, projectId, task, chat, waiting, archive, remove, reserved, createNote, taskState, askTask, close };
}

test("アーカイブ: 指定がなければ断り、付ければ子孫の予約も取りやめてからしまう。家系に作業中のものがあれば、予約を残して断る", async () => {
  const t = prepare();
  const parent = t.chat("親");
  const child = t.chat("子", { parent_chat_id: parent });
  await t.waiting(child);
  assert.deepEqual(await t.reserved(), [child]);
  assert.match(errorOf(await t.archive(parent, false)), /作業場所を移す予約がある/);

  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: parent }, body: { text: "親の作業" } });
  await until(() => isBusy(t, parent));
  assert.equal((await t.archive(parent)).status, 409);
  assert.deepEqual(await t.reserved(), [child]);
  release();
  await untilIdle(t, parent);

  assert.equal((await t.archive(parent)).status, 200);
  assert.deepEqual([await t.reserved(), typeof t.store.chats.get(child)?.archived_at], [[], "string"]);
});

test("削除と、ほかのプロジェクトへの移動も、先に予約を取りやめる", async () => {
  const t = prepare();
  const [gone, moved] = [t.chat("消す"), t.chat("移す")];
  await t.waiting(gone);
  await t.waiting(moved);
  assert.equal((await t.remove(gone)).status, 200);
  assert.equal(t.store.chats.get(gone), undefined);
  const other = t.store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  const res = await t.api("POST /api/chats/:chatId/move", { params: { chatId: moved }, body: { project_id: other.id } });
  assert.deepEqual([res.status, t.store.chats.get(moved)?.project_id, await t.reserved()], [200, other.id, []], errorOf(res));
});

test("取り消せない家系は、作業中・用意中・取りやめ中を分けて返す（予約のない家系は返さない）", async () => {
  const t = prepare();
  const refusals = async () => (await t.api("GET /api/reservations")).body.refusals;
  const [parent, other] = [t.chat("親"), t.chat("関わりのない作業")];
  const child = t.chat("子", { parent_chat_id: parent });
  await t.waiting(child);
  assert.deepEqual(await refusals(), []);
  t.provider.hold();
  for (const chatId of [parent, other]) await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "作業" } });
  for (const chatId of [parent, other]) await until(() => isBusy(t, chatId));
  assert.deepEqual(await refusals(), [{ chat_id: parent, reason: "busy" }]);
  for (const chatId of [parent, other]) t.runner.cancel(chatId);
  await untilIdle(t, parent);
  await untilIdle(t, other);

  const { id } = t.runner.reservationOf(child)!;
  await t.runner.startReservation(child, id);
  await until(() => t.runner.reservationOf(child)?.move.stage === "making");
  assert.deepEqual(await refusals(), [{ chat_id: child, reason: "preparing" }]);
  t.runner.cancelReservation(child, id);
  assert.deepEqual(await refusals(), [{ chat_id: child, reason: "cancelling" }]);
  await until(() => t.runner.reservationOf(child) === null, SLOW);
  await untilIdle(t, child);
});

test("待つ間に別の指示を足した新しいチャットを削除すると、戻す文は知らせずに残し、ゴミ箱から戻したときに入力欄へ戻す", async () => {
  const t = prepare();
  const events: BusEvent[] = [];
  onTestFinished(t.bus.subscribe((e) => void events.push(e)));
  const returned = () => events.flatMap((e) => (e.type === "returned_draft" ? [[e.draft.chat_id, e.draft.body.text]] : []));
  const id = t.chat("はじめ");
  t.runner.addReserved(id, await t.runner.planMove(null, t.project, to("feat/a")), { text: "作って" }, { from_draft: { titled: false } });
  gitIn(t.project.repo_path)("worktree", "add", "-b", "feat/a", `${tempDir()}/w`);
  await until(() => t.runner.reservationOf(id)?.move.wait === "failed", SLOW);
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: id }, body: { text: "テストも", when: "later" } });

  const res = await t.remove(id);
  assert.deepEqual([res.status, t.store.chats.get(id), returned(), (await t.api("GET /api/returned-drafts")).body], [200, undefined, [], []], errorOf(res));
  const restored = await t.api("POST /api/trash/:itemId/restore", { params: { itemId: res.body.trash_id }, body: {} });
  assert.deepEqual([restored.status, returned()], [200, [[id, "作って"]]], errorOf(restored));
});

test("親を削除して子の予約を取りやめるとき、子の入力欄へ戻す文も知らせずに残す（すぐ消えるチャットに書かれて失われないように）", async () => {
  const t = prepare();
  const events: BusEvent[] = [];
  onTestFinished(t.bus.subscribe((e) => void events.push(e)));
  const parent = t.chat("親");
  const child = t.chat("子", { parent_chat_id: parent });
  t.runner.addReserved(child, await t.runner.planMove(null, t.project, to("feat/a")), { text: "作って" }, { from_draft: { titled: false } });
  gitIn(t.project.repo_path)("worktree", "add", "-b", "feat/a", `${tempDir()}/w`);
  await until(() => t.runner.reservationOf(child)?.move.wait === "failed", SLOW);
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId: child }, body: { text: "テストも", when: "later" } });
  const res = await t.remove(parent);
  assert.deepEqual([res.status, t.store.chats.get(child), events.filter((e) => e.type === "returned_draft")], [200, undefined, []], errorOf(res));
});

test("始まらないままゴミ箱へ入ったチャットと、もう記録がなく見分けられないチャットを答える（スマホの書きかけを残すため）", async () => {
  const t = prepare();
  const [empty, talked, alive] = [t.chat("空"), t.chat("話した"), t.chat("ある")];
  t.store.events.add(talked, { type: "user", text: "x", message_uuid: "u1" });
  for (const id of [empty, talked]) assert.equal((await t.remove(id)).status, 200);
  const { body } = await t.api("GET /api/unstarted-chats", { query: { ids: `${empty},${talked},${alive},99,x` } });
  assert.deepEqual(body.chat_ids, [empty, 99]);
});

test("始まる前の新しいチャット: 削除は、取りやめて入ったゴミ箱の行を返す。アーカイブは、ゴミ箱へ入れたことを知らせる", async () => {
  const t = prepare();
  const git = gitIn(t.project.repo_path);
  /** 用意に失敗させて（同じブランチをほかのワークツリーが使っている）、人の答えを待つようにする */
  const start = async (branch: string) => {
    const chatId = t.chat(branch);
    t.runner.addReserved(chatId, await t.runner.planMove(null, t.project, to(branch)), { text: "はじめ" }, { from_draft: null });
    git("worktree", "add", "-b", branch, `${tempDir()}/w`);
    await until(() => t.runner.reservationOf(chatId)?.move.wait === "failed", SLOW);
    return chatId;
  };
  const removed = await start("feat/a");
  const res = await t.remove(removed);
  assert.deepEqual([res.status, res.body.trash_id], [200, t.store.chats.trashIdOf(removed)], errorOf(res));
  const kept = await start("feat/b");
  const archived = await t.archive(kept);
  assert.deepEqual([archived.status, /まだ始まっていないチャット/.test(errorOf(archived)), t.store.chats.get(kept)], [409, true, undefined], errorOf(archived));
});

test("ノートを人がゴミ箱へ入れると、予約のあるノートのチャットも取りやめて一緒に入る。人の指定なしで入れるとき（AI）は残す", async () => {
  const t = prepare();
  await t.createNote("案.md");
  await t.createNote("別.md");
  const [a, b] = [t.chat("案", { note_path: "案.md" }), t.chat("別", { note_path: "別.md" })];
  await t.waiting(a);
  await t.waiting(b);
  assert.equal((await t.api("DELETE /api/projects/:projectId/note", { params: { projectId: t.projectId }, query: { path: "案.md" } })).status, 200);
  assert.equal(t.store.chats.get(a), undefined);
  await t.notes.files.trash(t.project, "別.md");
  assert.deepEqual([t.store.chats.get(b)?.id, await t.reserved()], [b, [b]]);
});

test("ノートをほかの欄へ動かすと、予約を取りやめてからチャットも移る", async () => {
  const t = prepare();
  await t.createNote("案.md");
  const chatId = t.chat("案", { note_path: "案.md" });
  await t.waiting(chatId);
  const other = t.store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  const res = await t.api("POST /api/projects/:projectId/notes/move", { params: { projectId: t.projectId }, body: { from: "案.md", to: "案.md", to_project_id: other.id } });
  assert.deepEqual([res.status, t.store.chats.get(chatId)?.project_id, await t.reserved()], [200, other.id, []], errorOf(res));
});

test("守るフォルダなので断られるゴミ箱・移動では、中のノートのチャットの予約を取りやめない", async () => {
  const t = prepare();
  await t.createNote("_tasks/メモ.md");
  const chatId = t.chat("メモ", { note_path: "_tasks/メモ.md" });
  await t.waiting(chatId);
  const other = t.store.projects.create({ name: "ほか", repo_path: tempDir(), provider: "claude" });
  const params = { projectId: t.projectId };
  const refused = [
    await t.api("DELETE /api/projects/:projectId/note", { params, query: { path: "_tasks" } }),
    await t.api("POST /api/projects/:projectId/notes/move", { params, body: { from: "_tasks", to: "別", to_project_id: other.id } }),
    await t.api("POST /api/projects/:projectId/notes/move", { params, body: { from: "_tasks", to: "別", to_area: "ai_hidden", note_chats: "trash" } }),
  ];
  assert.deepEqual([refused.map((r) => r.status), await t.reserved()], [[409, 409, 409], [chatId]], refused.map(errorOf).join());
});

test("タスクを消す: 先に予約を取りやめ、頼んだチャットは残る", async () => {
  const t = prepare();
  const id = t.chat("相談");
  await t.askTask(id);
  const gone: string[] = [];
  onTestFinished(t.bus.subscribe((e) => void (e.type === "notes" && gone.push(`予約 ${t.runner.reservationOf(id) ? "あり" : "なし"}`))));
  const res = await t.api("DELETE /api/projects/:projectId/tasks/:number", { params: t.task });
  assert.deepEqual([res.status < 300, t.store.chats.get(id)?.id, await t.reserved()], [true, id, []], JSON.stringify(res.body));
  // フォルダをゴミ箱へ入れるときには、もう取りやめている
  assert.deepEqual([...new Set(gone)], ["予約 なし"]);
});

test("タスクの片付け: 様子が変わって確かめを出し直すときは、予約をもう取り消したことを添える。タスクは頼む前の状態に戻る", async () => {
  const t = prepare();
  const id = t.chat("相談");
  await t.askTask(id);
  const zero = { ok: true, count: 0 } as const;
  const seen = { tip: null, detached: false, changes: zero, unpushed: zero, only_here: zero, has_remote: false, pushed: false };
  const { body } = await t.close({ picks: [{ kind: "branch", branch: "feat/gone", delete_remote: null, seen }] });
  assert.ok(body.kind === "changed", JSON.stringify(body));
  assert.match(body.reason, /「feat\/gone」は、もう残っていない.*予約は、もう取り消しました/);
  assert.deepEqual([await t.taskState(), await t.reserved()], ["impl_waiting", []]);
});

test("タスクの片付け: 自分のタスクの予約は取りやめてからしまい、ほかの予約があるチャットは残して理由を出す", async () => {
  const t = prepare();
  const [asked, other] = [t.chat("相談"), t.chat("別の相談")];
  await t.askTask(asked);
  for (const chatId of [asked, other]) await t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: t.task, body: { chat_id: chatId } });
  await t.waiting(other);
  assert.deepEqual((await t.reserved()).sort(), [asked, other]);
  const res = await t.close({ chat_action: "archive" });
  assert.equal(res.status, 200, errorOf(res));
  assert.equal(res.body.kind, "partial");
  assert.deepEqual([typeof t.store.chats.get(asked)?.archived_at, t.store.chats.get(other)?.archived_at, await t.reserved()], ["string", null, [other]]);
  assert.match(JSON.stringify(res.body), /作業場所を移す予約があるチャットはアーカイブできません/);
  assert.equal(await t.taskState(), "cancelled");
});
