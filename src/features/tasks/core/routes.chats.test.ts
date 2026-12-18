// API のテスト: タスクとチャットのつながり（つなぐ・外す・つなぎ替える・子孫の引き継ぎと子チャットだけを断る・ファイルのチャット・チャットに添えるタスクと知らせ・
// ほかのプロジェクトへ移す・親から外す・タスクを消す・確かめのつなぎ替えとアーカイブ・人の完了・取消のアーカイブ）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { CHILD_CHAT_LINK_NOTE, CHILD_CHAT_UNLINK_NOTE, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskDetail, TaskEventDetail, TaskMoveVia } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupLinks() {
  const t = setup({ features: ["tasks", "childChats"] });
  const projectId = t.project.id;
  // 知らせは SSE と同じく配った時点で JSON にする（添えるタスクは JSON にするときに決まるため）
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(JSON.parse(JSON.stringify(e)) as BusEvent));
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const chat = (patch: { title?: string; parent_chat_id?: number; note_path?: string } = {}): Chat => t.store.chats.create({ project_id: projectId, provider: "claude", title: "チャット", status: "completed", ...patch });
  const link = (number: number, chatId: number, relink?: boolean) =>
    t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: relink === undefined ? { chat_id: chatId } : { chat_id: chatId, relink } });
  const unlink = (number: number, chatId: number) => t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId } });
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  /** チャット 1 件の応答に添えたタスク（「番号:つながり方」。なければ null） */
  const taskOf = async (chatId: number) => {
    const task = ((await t.api("GET /api/chats/:chatId", { params: { chatId } })).body.chat as Chat).task;
    return task && `${task.number}:${task.link}`;
  };
  /** 知らせ chat で配ったそのチャットの添えたタスク（古い順） */
  const published = (chatId: number) => events.flatMap((e) => (e.type === "chat" && e.chat.id === chatId ? [e.chat.task && `${e.chat.task.number}:${e.chat.task.link}`] : []));
  /** 1 件の画面のチャット（「ID:つながり方」を ID の順に） */
  const chatsOf = async (number: number) => (await detail(number)).chats.map((c) => `${c.id}:${c.task?.link}`).sort();
  const records = async (number: number) => (await detail(number)).events.map((e) => e.detail).filter((d): d is Extract<TaskEventDetail, { kind: "chat_linked" | "chat_unlinked" }> => d.kind.startsWith("chat_"));
  const taskId = (number: number) => (t.k.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND number = ?").get(projectId, number) as { id: number }).id;
  /** 確かめを出す（AI のツールと同じ形の行を入れる） */
  const propose = (number: number, kind: string, payload: object = {}) =>
    (t.k.db.prepare("INSERT INTO task_proposals (project_id, task_id, kind, payload, status) VALUES (?, ?, ?, ?, 'pending') RETURNING id").get(projectId, taskId(number), kind, JSON.stringify(payload)) as { id: number }).id;
  const accept = (id: number, body: { archive_chats?: boolean } = {}) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body });
  /** 確かめのいまの状態 */
  const statusOf = async (id: number) => (await t.api("GET /api/task-proposals/:proposalId", { params: { proposalId: id } })).body.status as string;
  return { ...t, projectId, events, create, chat, link, unlink, detail, taskOf, published, chatsOf, records, propose, accept, statusOf };
}

test("つなぐと、1 件の画面のチャット・記録と、チャットの応答・一覧・知らせに添えるタスクに出る（子孫は引き継ぐ）", async () => {
  const { api, projectId, events, create, chat, link, taskOf, published, chatsOf, records } = setupLinks();
  const n = await create("設計");
  const parent = chat({ title: "親" });
  const child = chat({ title: "子", parent_chat_id: parent.id });
  const grandchild = chat({ title: "孫", parent_chat_id: child.id });
  assert.equal(await taskOf(parent.id), null);
  events.length = 0;

  const linked = await link(n, parent.id);
  assert.equal(linked.status, 201);
  assert.deepEqual(await chatsOf(n), [`${parent.id}:direct`, `${child.id}:inherited`, `${grandchild.id}:inherited`]);
  assert.deepEqual(await records(n), [{ kind: "chat_linked", chat_id: parent.id, title: "親" }]);
  assert.equal(await taskOf(parent.id), `${n}:direct`);
  assert.equal(await taskOf(grandchild.id), `${n}:inherited`);
  const listed = ((await api("GET /api/projects/:projectId/chats", { params: { projectId } })).body as Chat[]).find((c) => c.id === child.id);
  assert.deepEqual({ ...listed?.task, state_changed_at: null }, { number: n, name: "設計", state: "spec_writing", state_changed_at: null, link: "inherited" });
  // 知らせ: このタスクの tasks と、チャットと子孫の chat（添えたタスク付き）
  assert.ok(events.some((e) => e.type === "tasks" && e.number === n));
  assert.deepEqual(published(parent.id), [`${n}:direct`]);
  assert.deepEqual(published(grandchild.id), [`${n}:inherited`]);
  // 同じタスクにもう一度つないでも何も変わらない
  assert.equal((await link(n, parent.id)).status, 201);
  assert.equal((await records(n)).length, 1);
});

test("ほかのタスクにつながったチャットは relink を付けたときだけつなぎ替え、両方の記録に残る。ほかのプロジェクト・ないチャットはつながない", async () => {
  const { store, create, chat, link, taskOf, chatsOf, records } = setupLinks();
  const a = await create("前");
  const b = await create("後");
  const c = chat({ title: "続き" });
  await link(a, c.id);
  const refused = await link(b, c.id);
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /0001 前/);
  assert.equal(await taskOf(c.id), `${a}:direct`);

  assert.equal((await link(b, c.id, true)).status, 201);
  assert.equal(await taskOf(c.id), `${b}:direct`);
  assert.deepEqual(await chatsOf(a), []);
  assert.deepEqual((await records(a)).at(-1), { kind: "chat_unlinked", chat_id: c.id, title: "続き", moved: true, left_project: false });
  assert.deepEqual(await records(b), [{ kind: "chat_linked", chat_id: c.id, title: "続き" }]);

  const other = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  const elsewhere = store.chats.create({ project_id: other.id, provider: "claude", title: "よそ", status: "completed" });
  assert.equal((await link(a, elsewhere.id)).status, 400);
  assert.equal((await link(a, 99999)).status, 404);
  assert.equal((await link(99, c.id)).status, 404);
});

test("外す: 直につないだ行を消して記録に残り、子孫も外れる。子チャットだけをつなぐ・つなぎ替える・外すのは断る（親にタスクがなくても）", async () => {
  const { k, create, chat, link, unlink, taskOf, records } = setupLinks();
  const n = await create("外す");
  const other = await create("ほか");
  const parent = chat({ title: "親" });
  const child = chat({ title: "子", parent_chat_id: parent.id });
  const grandchild = chat({ title: "孫", parent_chat_id: child.id });
  await link(n, parent.id);

  const refusedUnlink = await unlink(n, child.id);
  assert.equal(refusedUnlink.status, 400);
  assert.equal(errorOf(refusedUnlink), CHILD_CHAT_UNLINK_NOTE);
  for (const [number, relink] of [[other, undefined], [other, true], [n, undefined]] as const) {
    const refused = await link(number, grandchild.id, relink);
    assert.equal(refused.status, 400);
    assert.equal(errorOf(refused), CHILD_CHAT_LINK_NOTE);
  }
  assert.deepEqual([await taskOf(child.id), await taskOf(grandchild.id)], [`${n}:inherited`, `${n}:inherited`]);

  // 親を外すと行が消え、子孫も外れる。親にタスクがなくても、子チャットだけはつながない
  assert.equal((await unlink(n, parent.id)).status, 200);
  assert.deepEqual([await taskOf(parent.id), await taskOf(grandchild.id)], [null, null]);
  assert.equal((await unlink(n, parent.id)).status, 409);
  assert.equal((await link(n, child.id)).status, 400);
  assert.equal((k.db.prepare("SELECT COUNT(*) AS n FROM task_chats").get() as { n: number }).n, 0);
  assert.deepEqual(
    (await records(n)).map((d) => `${d.kind}:${d.chat_id}`),
    [`chat_linked:${parent.id}`, `chat_unlinked:${parent.id}`],
  );
});

test("タスクのフォルダの中のノートのチャットはファイルのチャット（外せない）。名前・状態を変えると、タスクのチャットに添えるタスクも知らせ直す", async () => {
  const { api, projectId, events, create, chat, unlink, taskOf, published, chatsOf } = setupLinks();
  const n = await create("仕様");
  const file = chat({ title: "仕様のチャット", note_path: "タスク/0001_仕様/仕様.md" });
  const child = chat({ title: "子", parent_chat_id: file.id });
  chat({ title: "タスク候補", note_path: "タスク/タスク候補/案.md" });
  assert.equal(await taskOf(file.id), `${n}:file`);
  assert.deepEqual(await chatsOf(n), [`${file.id}:file`, `${child.id}:inherited`]);
  const refused = await unlink(n, file.id);
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /ファイルのチャットは外せません/);

  // 名前を変えるとフォルダが動き、ノートのチャットも付いていく（つながりは切れない）
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { name: "仕様書" } });
  const renamed = ((await api("GET /api/chats/:chatId", { params: { chatId: file.id } })).body.chat as Chat).task;
  assert.equal(renamed?.name, "仕様書");
  assert.equal(renamed?.link, "file");
  assert.equal(published(child.id).at(-1), `${n}:inherited`);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "cancelled", via: "menu", cancel_reason: "要らない" } });
  assert.equal(((await api("GET /api/chats/:chatId", { params: { chatId: child.id } })).body.chat as Chat).task?.state, "cancelled");
  // 知らせに添えたタスクも、変えたあとの名前と状態
  const sent = events.flatMap((e) => (e.type === "chat" && e.chat.id === child.id ? [e.chat.task] : [])).at(-1);
  assert.deepEqual({ name: sent?.name, state: sent?.state, link: sent?.link }, { name: "仕様書", state: "cancelled", link: "inherited" });
});

test("ほかのプロジェクトへ移すと、つながりの行は消えて記録に残る（子チャットも一緒に外れる）", async () => {
  const { api, store, create, chat, link, taskOf, chatsOf, records, k } = setupLinks();
  const n = await create("移す");
  const parent = chat({ title: "親" });
  const child = chat({ title: "子", parent_chat_id: parent.id });
  await link(n, parent.id);
  const other = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  const moved = await api("POST /api/chats/:chatId/move", { params: { chatId: parent.id }, body: { project_id: other.id } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.task, null);
  assert.equal(await taskOf(parent.id), null);
  assert.equal(await taskOf(child.id), null);
  assert.deepEqual(await chatsOf(n), []);
  assert.deepEqual((await records(n)).at(-1), { kind: "chat_unlinked", chat_id: parent.id, title: "親", moved: false, left_project: true });
  assert.equal((k.db.prepare("SELECT COUNT(*) AS n FROM task_chats").get() as { n: number }).n, 0);
});

test("子チャットを親から外すと、子孫も親から引き継いだタスクが外れて知らせ直す", async () => {
  const { api, create, chat, link, published, taskOf } = setupLinks();
  const n = await create("親から外す");
  const parent = chat({ title: "親" });
  const child = chat({ title: "子", parent_chat_id: parent.id });
  const grandchild = chat({ title: "孫", parent_chat_id: child.id });
  await link(n, parent.id);
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: child.id }, body: { parent_chat_id: null } })).status, 200);
  assert.equal(await taskOf(child.id), null);
  assert.equal(published(grandchild.id).at(-1), null);
});

test("タスクを消すと、つないだチャットは残りつながりだけ外れる（知らせ直す）。フォルダの中のノートのチャットはフォルダと一緒にゴミ箱へ", async () => {
  const { api, k, projectId, create, chat, link, taskOf, published, noteFake, project } = setupLinks();
  const n = await create("消す");
  const linked = chat({ title: "つないだ" });
  const file = chat({ title: "ファイル", note_path: "タスク/0001_消す/消す.md" });
  await link(n, linked.id);
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId, number: n } })).status, 204);
  assert.equal(await taskOf(linked.id), null);
  assert.equal(published(linked.id).at(-1), null);
  assert.equal((await api("GET /api/chats/:chatId", { params: { chatId: file.id } })).status, 404);
  assert.equal(fs.existsSync(path.join(noteFake.defaultDir, project.name, "タスク", "0001_消す")), false);
  assert.equal((k.db.prepare("SELECT COUNT(*) AS n FROM task_chats").get() as { n: number }).n, 0);
});

test("確かめ「つなぎ替える」を押すとつなぎ替わり、取消の確かめで「つないだチャットもアーカイブする」を選ぶとタスクのチャットをしまう", async () => {
  const { api, projectId, create, chat, link, taskOf, detail, propose, accept } = setupLinks();
  const a = await create("前");
  const b = await create("後");
  const c = chat({ title: "続き" });
  const child = chat({ title: "子", parent_chat_id: c.id });
  await link(a, c.id);

  assert.equal((await accept(propose(b, "relink_chat", { chat_id: c.id }))).status, 200);
  assert.equal(await taskOf(c.id), `${b}:direct`);

  // 実装中にしてから取消の確かめを押す（子チャットは親と一緒にしまう）
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: b }, body: { text: "やる" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: b }, body: { state: "impl_waiting", via: "menu" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: b }, body: { state: "implementing", via: "start" } });
  assert.equal((await accept(propose(b, "cancel", { reason: "やめた" }), { archive_chats: true })).status, 200);
  const chats = (await detail(b)).chats;
  assert.deepEqual(chats.map((x) => [x.id, x.archived_at !== null]).sort(), [[c.id, true], [child.id, true]].sort());
});

test("つなぎ替えの確かめは、人が先にそのタスクへつないだ・チャットをほかのプロジェクトへ移した・消したら「済んでいます」になり、押せない", async () => {
  const { api, store, create, chat, link, propose, accept, statusOf } = setupLinks();
  const a = await create("前");
  const b = await create("後");
  const [first, second, third] = [chat({ title: "一" }), chat({ title: "二" }), chat({ title: "三" })];
  for (const c of [first, second, third]) await link(a, c.id);
  const relinkTo = (chatId: number) => propose(b, "relink_chat", { chat_id: chatId });
  const [p1, p2, p3] = [relinkTo(first.id), relinkTo(second.id), relinkTo(third.id)] as const;

  await link(b, first.id, true);
  assert.equal(await statusOf(p1), "stale");
  assert.equal((await accept(p1)).status, 409);
  const other = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  assert.equal((await api("POST /api/chats/:chatId/move", { params: { chatId: second.id }, body: { project_id: other.id } })).status, 200);
  assert.equal(await statusOf(p2), "stale");
  assert.equal((await api("DELETE /api/chats/:chatId", { params: { chatId: third.id } })).status, 200);
  assert.equal(await statusOf(p3), "stale");
});

test("子チャットへのつなぎ替えの確かめは、押すと「済んでいます」になり、残っていたものもつなぐ・外すのあとに済みになる", async () => {
  const { create, chat, link, taskOf, propose, accept, statusOf } = setupLinks();
  const a = await create("前");
  const b = await create("後");
  const parent = chat({ title: "親" });
  const child = chat({ title: "子", parent_chat_id: parent.id });
  await link(a, parent.id);
  const pressed = propose(b, "relink_chat", { chat_id: child.id });
  assert.equal((await accept(pressed)).status, 409);
  assert.equal(await statusOf(pressed), "stale");
  assert.equal(await taskOf(child.id), `${a}:inherited`);
  const left = propose(b, "relink_chat", { chat_id: child.id });
  await link(b, chat({ title: "ほか" }).id);
  assert.equal(await statusOf(left), "stale");
});

test("人が完了・取消にするとき archive_chats を付けると、つないだチャットもしまう（付けなければしまわない。ほかの移り方では何もしない）", async () => {
  const { api, projectId, create, chat, link, detail } = setupLinks();
  const n = await create("しまう");
  const c = chat({ title: "続き" });
  const child = chat({ title: "子", parent_chat_id: c.id });
  await link(n, c.id);
  const patch = (body: { state: TaskState; via: TaskMoveVia; cancel_reason?: string; archive_chats?: boolean }) =>
    api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body });
  const archived = async () => (await detail(n)).chats.map((x) => [x.id, x.archived_at !== null]).sort();

  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "やる" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } });
  assert.equal((await patch({ state: "implementing", via: "start", archive_chats: true })).status, 200);
  assert.equal((await patch({ state: "impl_review_waiting", via: "menu" })).status, 200);
  assert.equal((await patch({ state: "done", via: "menu" })).status, 200);
  assert.deepEqual(await archived(), [[c.id, false], [child.id, false]].sort());

  // 完了から実装後レビュー確認へ戻して取消にする（子チャットは親と一緒にしまう）
  assert.equal((await patch({ state: "impl_review_checking", via: "menu" })).status, 200);
  assert.equal((await patch({ state: "cancelled", via: "menu", cancel_reason: "やめた", archive_chats: true })).status, 200);
  assert.deepEqual(await archived(), [[c.id, true], [child.id, true]].sort());
});
