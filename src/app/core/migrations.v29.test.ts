import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v29: タスクに作業を頼まれたチャットと時刻を足し（いまのタスクは空）、チャットを消すとチャットだけ空になる", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v28 = openDb(file, MIGRATIONS.slice(0, 28));
  const project = Number(v28.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v28.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'implementing')").run(project);
  v28.close();

  const db = openDb(file, MIGRATIONS.slice(0, 29));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 29);
    assert.deepEqual({ ...db.prepare("SELECT worker_chat_id, worker_chat_at FROM tasks").get() }, { worker_chat_id: null, worker_chat_at: null });
    const chat = Number(db.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id").get(project)!.id);
    // 時刻のないチャットは入れられない（いつから頼まれたかを必ず持つ）
    assert.throws(() => db.prepare("UPDATE tasks SET worker_chat_id = ?").run(chat), /CHECK constraint failed/);
    db.prepare("UPDATE tasks SET worker_chat_id = ?, worker_chat_at = '2026-01-01T00:00:00.000Z'").run(chat);
    db.prepare("DELETE FROM chats WHERE id = ?").run(chat);
    assert.deepEqual({ ...db.prepare("SELECT worker_chat_id, worker_chat_at FROM tasks").get() }, { worker_chat_id: null, worker_chat_at: "2026-01-01T00:00:00.000Z" });
  } finally {
    db.close();
  }
});
