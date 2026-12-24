// API のテスト: もうすぐ消えるチャット（一覧・残す・確かめて消す・見えていた日・自動でゴミ箱に入れる）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { setup } from "@/app/core/testing/testServer";
import { manualClock } from "@/foundation/core/testing/manualClock";

const DAY = 24 * 60 * 60 * 1000;
const NOON = new Date(2026, 11, 23, 12).getTime();
const ago = (days: number) => new Date(NOON - days * DAY).toISOString();

interface Old {
  days: number;
  archived?: boolean;
  parent?: number;
  note_path?: string;
}

function setupExpiry(features: Parameters<typeof setup>[0] = {}) {
  const clock = manualClock(NOON);
  const t = setup({ features: ["chatExpiry"], clock, ...features });
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(e));
  /** days 日前から動いていないチャット（archived なら同じ日にアーカイブした） */
  const old = ({ days, archived = false, parent, note_path }: Old): number => {
    const { id } = t.store.chats.create({ project_id: t.project.id, provider: "claude", title: "古い", status: "completed", parent_chat_id: parent ?? null, note_path });
    t.k.db.prepare("UPDATE chats SET active_at = ?, archived_at = ? WHERE id = ?").run(ago(days), archived ? ago(days) : null, id);
    return id;
  };
  const start = () => t.startFeature("chatExpiry");
  const list = async () => (await t.api("GET /api/chat-expiry")).body;
  const rows = async () => (await list()).map((i) => [i.chat_id, i.kind, i.days_left]);
  const post = (what: "keep" | "trash" | "seen", ...chat_ids: number[]) => t.api(`POST /api/chat-expiry/${what}`, { body: { chat_ids } });
  /** 確認を待っている組をゴミ箱に入れる（trash_id は、ゴミ箱の行にあることを確かめて外す） */
  const trash = async (...chat_ids: number[]) => {
    const { trashed, kept } = (await t.api("POST /api/chat-expiry/trash", { body: { chat_ids } })).body;
    const bin = new Map((await t.trashBin.list(t.project.id)).map((i) => [i.id, i.chat_id]));
    for (const row of trashed) assert.equal(bin.get(row.trash_id), row.chat_id);
    return { trashed: trashed.map((r) => r.chat_id), kept };
  };
  /** 次の日の昼まで進める（途中で 1 時間ごとの片付けが動く） */
  const nextDay = () => clock.advance(DAY);
  const alive = (id: number) => t.store.chats.get(id) !== undefined;
  const counts = () => events.flatMap((e) => (e.type === "chat_expiry" ? [e.count] : []));
  return { ...t, clock, events, old, start, list, rows, post, nextDay, alive, counts, trash };
}

test("一覧: 残り 7 日のものから、残りの少ない順に出る。組の子の数・未読・失敗・ノートの場所も入る", async () => {
  const { store, old, start, list, rows, counts } = setupExpiry();
  old({ days: 10 });
  const soon = old({ days: 25 });
  const waiting = old({ days: 40, note_path: "買い物.md" });
  const child = old({ days: 40, parent: waiting });
  const apart = old({ days: 28, parent: waiting, archived: true });
  store.chats.setUnread(child, true);
  start();
  assert.deepEqual(await rows(), [[waiting, "confirm", 0], [soon, "confirm", 5], [apart, "auto", 7]]);
  assert.deepEqual((await list())[0], {
    chat_id: waiting,
    title: "古い",
    project_id: store.chats.get(waiting)!.project_id,
    note_path: "買い物.md",
    kind: "confirm",
    days_left: 0,
    descendant_ids: [child, apart],
    archived_descendants: 1,
    unread: true,
    failed: false,
  });
  assert.deepEqual(counts(), [3]);
});

test("アーカイブしたチャット: 行が見えていた日だけ数え、7 日見えた次の日にゴミ箱へ入る。同じ日に何度見えても 1 日", async () => {
  const { old, start, rows, post, nextDay, alive, trashBin, project } = setupExpiry();
  const id = old({ days: 100, archived: true });
  start();
  for (let left = 7; left >= 1; left--) {
    assert.deepEqual(await rows(), [[id, "auto", left]]);
    // 見えていない日は、残りが減らない
    await nextDay();
    assert.deepEqual(await rows(), [[id, "auto", left]]);
    await post("seen", id);
    await post("seen", id);
    assert.deepEqual(await rows(), [[id, "auto", left]]);
    await nextDay();
  }
  assert.equal(alive(id), false);
  assert.deepEqual(await rows(), []);
  assert.deepEqual((await trashBin.list(project.id)).map((i) => i.chat_id), [id]);
});

test("アーカイブしていないチャット: 答えるまで何日でも残り、「見えていた」でも消えない。削除を押すとゴミ箱へ入る", async () => {
  const { old, start, rows, post, nextDay, alive, trash } = setupExpiry();
  const [waiting, soon] = [old({ days: 40 }), old({ days: 23 })];
  start();
  for (let i = 0; i < 5; i++) {
    await post("seen", waiting, soon);
    await nextDay();
  }
  assert.deepEqual(await rows(), [[waiting, "confirm", 0], [soon, "confirm", 2]]);
  // まだ 30 日たっていないものは、頼まれても消さずに返す
  assert.deepEqual(await trash(waiting, soon), { trashed: [waiting], kept: [soon] });
  assert.deepEqual([alive(waiting), alive(soon)], [false, true]);
});

test("あと 30 日残す: 組の全員を数え直して一覧から外す。並び順（最後に動いた日）は変えず、別の組の子はそのまま", async () => {
  const { store, old, start, rows, post, nextDay } = setupExpiry();
  const parent = old({ days: 40 });
  const child = old({ days: 40, parent });
  const apart = old({ days: 40, parent, archived: true });
  start();
  await post("keep", parent);
  assert.deepEqual(await rows(), [[apart, "auto", 7]]);
  assert.deepEqual([...store.chats.keptFrom().keys()], [parent, child]);
  assert.equal(store.chats.get(parent)!.active_at, ago(40));
  for (let i = 0; i < 23; i++) await nextDay();
  assert.deepEqual(await rows(), [[parent, "confirm", 7], [apart, "auto", 7]]);
});

test("対象外: 固定・答えていない承認・送信待ちが親子のどれか 1 つにあれば、一覧に出さない。別の組の子は、親の固定では外れない", async () => {
  const { store, approvals, project, old, start, rows } = setupExpiry();
  const pinned = old({ days: 40 });
  const apart = old({ days: 40, parent: pinned, archived: true });
  store.chats.setPinned(pinned, true);
  const asking = old({ days: 40 });
  approvals.request({ chatId: old({ days: 40, parent: asking }), projectId: project.id }, { kind: "permission", toolName: "Bash", input: {}, canRemember: false }, new AbortController().signal);
  const queued = old({ days: 40 });
  store.outbox.save(queued, { now: [], later: [{ id: "q", text: "続き", attachments: [], options: {}, created_at: ago(40) }], stops: [], paused: true });
  start();
  assert.deepEqual(await rows(), [[apart, "auto", 7]]);
});

test("一覧から外れるのは操作のすぐあと。固定を外しても前の数えは使わず、7 日を初めから数える", async () => {
  const { store, clock, old, start, rows, post, nextDay, counts, k } = setupExpiry();
  const id = old({ days: 100, archived: true });
  start();
  await post("seen", id);
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 6]]);
  // 数え始めた日時（basis）の変わらない変化: 印だけを付けて外す
  const pin = (on: 0 | 1) => {
    k.db.prepare("UPDATE chats SET pinned = ? WHERE id = ?").run(on, id);
    store.chats.republish([id]);
  };
  pin(1);
  await clock.advance(1000);
  assert.deepEqual(counts(), [1, 1, 0]);
  pin(0);
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 7]]);
});

test("押す直前に動き始めたチャットは消さない（判定し直して残す）", async () => {
  const { store, old, start, trash, alive } = setupExpiry();
  const [moved, waiting] = [old({ days: 40 }), old({ days: 40 })];
  start();
  store.chats.update(moved, { status: "running" });
  assert.deepEqual(await trash(moved, waiting, 9999), { trashed: [waiting], kept: [moved, 9999] });
  assert.equal(alive(moved), true);
});

test("終わっていないタスクにつながるチャットは対象外。タスクを読めないときは消さず、7 日の数えも残し、「あと 30 日残す」は効く", async () => {
  const { api, project, k, old, start, rows, post, nextDay } = setupExpiry({ features: ["chatExpiry", "tasks"] });
  const id = old({ days: 100, archived: true });
  const at = { params: { projectId: project.id } };
  const { number } = (await api("POST /api/projects/:projectId/tasks", { ...at, body: { name: "設計" } })).body.task;
  const task = { params: { projectId: project.id, number } };
  await api("POST /api/projects/:projectId/tasks/:number/chats", { ...task, body: { chat_id: id } });
  const setState = (state: "done_checking" | "impl_waiting") => api("PATCH /api/projects/:projectId/tasks/:number", { ...task, body: { state, via: "menu" } });
  const finish = async () => {
    await setState("done_checking");
    const body = { to: "done" as const, chat_action: "keep" as const, picks: [], counted: { remotes: [], merged: [] }, window_id: null };
    assert.equal((await api("POST /api/projects/:projectId/tasks/:number/cleanup", { ...task, body })).status, 200);
  };
  start();
  assert.deepEqual(await rows(), []);
  // 完了確認は、まだ終わっていない（片付けを選ぶまでチャットを残す）
  await setState("done_checking");
  await nextDay();
  assert.deepEqual(await rows(), []);
  await finish();
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 7]]);
  await post("seen", id);
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 6]]);

  k.db.exec("ALTER TABLE tasks RENAME TO tasks_unreadable");
  await nextDay();
  assert.deepEqual(await rows(), []);
  k.db.exec("ALTER TABLE tasks_unreadable RENAME TO tasks");
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 6]]);

  await setState("impl_waiting");
  await nextDay();
  assert.deepEqual(await rows(), []);
  await finish();
  await nextDay();
  assert.deepEqual(await rows(), [[id, "auto", 7]]);

  // 読めない間に「あと 30 日残す」を押しても、数え直しを書く
  k.db.exec("ALTER TABLE tasks RENAME TO tasks_unreadable");
  await post("keep", id);
  k.db.exec("ALTER TABLE tasks_unreadable RENAME TO tasks");
  await nextDay();
  assert.deepEqual(await rows(), []);
});

test("まとめて削除: 親と一緒に入った、アーカイブした子は「残した」に数えない", async () => {
  const { old, start, trash, alive } = setupExpiry();
  const parent = old({ days: 40 });
  const child = old({ days: 40, parent, archived: true });
  // アーカイブした子の下の、一覧に戻した孫（子の組も確認が要る）
  const grandchild = old({ days: 40, parent: child });
  start();
  assert.deepEqual(await trash(parent, child), { trashed: [parent], kept: [] });
  assert.deepEqual([parent, child, grandchild].map(alive), [false, false, false]);
});
