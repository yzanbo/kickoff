import assert from "node:assert/strict";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

const AT = "2026-12-01T00:00:00.000Z";

/** v32 の DB に、プロジェクト・タスク・チャット・つながりの行・確かめを入れる形 */
function seedV32(db: DatabaseSync) {
  const id = (sql: string, ...params: (string | number | null)[]) => Number(db.prepare(sql).get(...params)!.id);
  const project = id("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id");
  const task = (n: number) => id("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, ?, ?, 'implementing') RETURNING id", project, n, `000${n}_t${n}`);
  const chat = (title: string, parent: number | null, extra: { note?: string; archived?: boolean; trashed?: boolean; event?: number } = {}) =>
    id(
      `INSERT INTO chats (project_id, provider, permission_mode, status, title, parent_chat_id, parent_event_id, note_path, archived_at, archived_with_parent, trashed_at, trashed_with)
       VALUES (?, 'claude', 'default', 'idle', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      project,
      title,
      parent,
      extra.event ?? null,
      extra.note ?? null,
      extra.archived ? AT : null,
      extra.archived ? 1 : 0,
      extra.trashed ? AT : null,
      extra.trashed ? "trash-1" : null,
    );
  const row = (chatId: number, taskId: number | null) => db.prepare("INSERT INTO task_chats (chat_id, task_id, linked_by) VALUES (?, ?, 'user')").run(chatId, taskId);
  const event = (chatId: number) => id("INSERT INTO chat_events (chat_id, type, data) VALUES (?, 'user', '{\"text\":\"聞く\"}') RETURNING id", chatId);
  const relink = (taskId: number, chatId: number, status = "pending") =>
    id("INSERT INTO task_proposals (project_id, task_id, kind, payload, status) VALUES (?, ?, 'relink_chat', json_object('kind', 'relink_chat', 'chat_id', ?), ?) RETURNING id", project, taskId, chatId, status);
  return { project, task, chat, row, event, relink };
}

test("移行 v33: 親と同じタスクの子チャットの行は消して子のまま、親と違うタスク・子チャットだけ外したものは親から外して行を残す（どのチャットのタスクも変えない）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v32 = openDb(file, MIGRATIONS.slice(0, 32));
  const { task, chat, row, event } = seedV32(v32);
  const [t1, t2] = [task(1), task(2)];
  // a（t1）─ a1（t2）─ a11（t2）、a ─ a2（外した行。親と一緒にアーカイブ）、a ─ a3（t1）─ a31（行なし）─ a311（t1）
  const a = chat("親", null);
  row(a, t1);
  const asked = event(a);
  const a1 = chat("違う", a, { event: asked });
  row(a1, t2);
  const a11 = chat("違うの子", a1);
  row(a11, t2);
  const a2 = chat("外した", a, { archived: true });
  row(a2, null);
  const a3 = chat("同じ", a);
  row(a3, t1);
  const a31 = chat("同じの子", a3);
  const a311 = chat("同じの孫", a31);
  row(a311, t1);
  // 親にタスクがない: c ─ c1（t1）・c2（外した行）。ゴミ箱: d（t2）─ d1（t1）
  const c = chat("タスクなし", null);
  const c1 = chat("タスクなしの子", c);
  row(c1, t1);
  const c2 = chat("タスクなしの外した子", c);
  row(c2, null);
  const d = chat("ゴミ箱", null, { trashed: true });
  row(d, t2);
  const d1 = chat("ゴミ箱の子", d, { trashed: true });
  row(d1, t1);
  v32.close();

  const db = openDb(file, MIGRATIONS.slice(0, 33));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 33);
    const parentOf = (id: number) => (db.prepare("SELECT parent_chat_id FROM chats WHERE id = ?").get(id) as { parent_chat_id: number | null }).parent_chat_id;
    assert.deepEqual(
      [a1, a11, a2, a3, a31, a311, c1, c2, d1].map(parentOf),
      [null, a1, null, a, a3, a31, null, null, null],
    );
    const rows = db.prepare("SELECT chat_id, task_id FROM task_chats ORDER BY chat_id").all().map((r) => [r.chat_id, r.task_id]);
    assert.deepEqual(rows, [
      [a, t1],
      [a1, t2],
      [a2, null],
      [c1, t1],
      [c2, null],
      [d, t2],
      [d1, t1],
    ]);
    // 外したものは detachChat と同じ列を変える（アーカイブ・ゴミ箱はそのまま）
    const cols = (id: number) => ({ ...db.prepare("SELECT parent_event_id, group_id, archived_at, archived_with_parent, trashed_at, trashed_with FROM chats WHERE id = ?").get(id) });
    assert.deepEqual(cols(a1), { parent_event_id: null, group_id: null, archived_at: null, archived_with_parent: 0, trashed_at: null, trashed_with: null });
    assert.deepEqual(cols(a2), { parent_event_id: null, group_id: null, archived_at: AT, archived_with_parent: 0, trashed_at: null, trashed_with: null });
    assert.deepEqual(cols(d1), { parent_event_id: null, group_id: null, archived_at: null, archived_with_parent: 0, trashed_at: AT, trashed_with: "trash-1" });
    // 外したチャットにお知らせ、元の親に child_moved（聞いた記録の下に出す）
    const events = (id: number) => db.prepare("SELECT type, data FROM chat_events WHERE chat_id = ? ORDER BY id").all(id).map((e) => [e.type, JSON.parse(String(e.data))]);
    assert.deepEqual(events(a1), [["notice", { message: "子チャットは親チャットと同じタスクになる決まりになったので、このチャットだけにあったタスクのつながりを変えないよう、親チャットから外しました" }]]);
    assert.deepEqual(events(a), [
      ["user", { text: "聞く" }],
      ["child_moved", { chat_id: a1, title: "違う", anchor_event_id: asked, to_chat_id: null }],
      ["child_moved", { chat_id: a2, title: "外した", anchor_event_id: null, to_chat_id: null }],
    ]);
    assert.deepEqual(events(a3), []);
  } finally {
    db.close();
  }
});

test("移行 v33: いちばん上の親チャットのノートがタスクのフォルダの中ならそのタスクで決め、親のあるノートのチャットは通り抜ける。ほかのプロジェクトの親は決めきれないので親から外し、子チャットへのつなぎ替えの確かめは済みにする", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v32 = openDb(file, MIGRATIONS.slice(0, 32));
  const { task, chat, row, relink } = seedV32(v32);
  const [t1, t2] = [task(1), task(2)];
  // いちばん上の親がノートのチャット（タスク 1 のフォルダの中。行なし）: 同じタスクの子は従い、違うタスクの子は親から外す
  const note = chat("ノート", null, { note: "タスク/0001_t1/t1.md" });
  const noteChild = chat("ノートの子", note);
  row(noteChild, t1);
  const noteOther = chat("ノートの違う子", note);
  row(noteOther, t2);
  // 親のあるノートのチャット（タスク 2 のフォルダの中）は通り抜け、その上の行（タスク 1）で決める
  const top = chat("上", null);
  row(top, t1);
  const midNote = chat("間のノート", top, { note: "タスク/0002_t2/t2.md" });
  const midNoteChild = chat("間のノートの子", midNote);
  row(midNoteChild, t1);
  // タスク候補のフォルダのノートはタスクにならない
  const memo = chat("候補のノート", null, { note: "タスク/タスク候補/a.md" });
  const memoChild = chat("候補のノートの子", memo);
  row(memoChild, t1);
  // ノートのチャットでも行があればその行で決める
  const linkedNote = chat("つないだノート", null, { note: "メモ/a.md" });
  row(linkedNote, t1);
  const linkedNoteChild = chat("つないだノートの子", linkedNote);
  row(linkedNoteChild, t1);
  // ほかのプロジェクトの親（壊れた形）
  const other = Number(v32.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('q', '/tmp/q', 'claude', 0, 2) RETURNING id").get()!.id);
  const foreign = Number(v32.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id").get(other)!.id);
  const strayChild = chat("よその子", foreign);
  row(strayChild, t1);
  // 確かめ: 子のまま残る子チャットへのものは済みに、親から外したもの・押したものはそのまま
  const stays = relink(t1, linkedNoteChild);
  const moved = relink(t1, strayChild);
  const done = relink(t1, linkedNoteChild, "accepted");
  v32.close();

  const db = openDb(file, MIGRATIONS.slice(0, 33));
  try {
    const parentOf = (id: number) => (db.prepare("SELECT parent_chat_id FROM chats WHERE id = ?").get(id) as { parent_chat_id: number | null }).parent_chat_id;
    assert.deepEqual([noteChild, noteOther, midNoteChild, memoChild, linkedNoteChild, strayChild].map(parentOf), [note, null, midNote, null, linkedNote, null]);
    const rows = db.prepare("SELECT chat_id FROM task_chats ORDER BY chat_id").all().map((r) => r.chat_id);
    assert.deepEqual(rows, [noteOther, top, memoChild, linkedNote, strayChild]);
    const statusOf = (id: number) => ({ ...db.prepare("SELECT status, resolved_at IS NOT NULL AS resolved FROM task_proposals WHERE id = ?").get(id) });
    assert.deepEqual([stays, moved, done].map(statusOf), [
      { status: "stale", resolved: 1 },
      { status: "pending", resolved: 0 },
      { status: "accepted", resolved: 0 },
    ]);
    // 一時の表は残さない
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_temp_master WHERE name = 'v33_child_rows'").get()!.n, 0);
  } finally {
    db.close();
  }
});
