import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

const AT = "2026-12-01T00:00:00.000Z";

test("移行 v35: タスクに片付けの知らせの印（時刻と AI のチャット）を足し（いまのタスクは出さない）、時刻のないチャットは断り、チャットを消すとチャットだけ空になる", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v34 = openDb(file, MIGRATIONS.slice(0, 34));
  const project = Number(v34.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v34.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'done')").run(project);
  v34.close();

  const db = openDb(file, MIGRATIONS.slice(0, 35));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 35);
    const mark = () => ({ ...db.prepare("SELECT cleanup_notice_at, cleanup_notice_chat_id FROM tasks").get() });
    assert.deepEqual(mark(), { cleanup_notice_at: null, cleanup_notice_chat_id: null });
    const chat = Number(db.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id").get(project)!.id);
    // 時刻のないチャットは入れられない（出していない知らせのチャットを持たない）
    assert.throws(() => db.prepare("UPDATE tasks SET cleanup_notice_chat_id = ?").run(chat), /CHECK constraint failed/);
    db.prepare("UPDATE tasks SET cleanup_notice_at = ?, cleanup_notice_chat_id = ?").run(AT, chat);
    db.prepare("DELETE FROM chats WHERE id = ?").run(chat);
    assert.deepEqual(mark(), { cleanup_notice_at: AT, cleanup_notice_chat_id: null });
  } finally {
    db.close();
  }
});
