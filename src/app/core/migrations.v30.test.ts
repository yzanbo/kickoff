import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v30: タスクに最後に出した依頼の番号（いまのタスクは 0）といまの依頼の番号（空）を足し、いまの番号は出した番号の中だけ", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v29 = openDb(file, MIGRATIONS.slice(0, 29));
  const project = Number(v29.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v29.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'implementing')").run(project);
  v29.close();

  const db = openDb(file, MIGRATIONS.slice(0, 30));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 30);
    const read = () => ({ ...db.prepare("SELECT last_request_number, request_number FROM tasks").get() });
    assert.deepEqual(read(), { last_request_number: 0, request_number: null });
    // まだ出していない番号・0 は、いまの番号にできない
    assert.throws(() => db.prepare("UPDATE tasks SET request_number = 1").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("UPDATE tasks SET last_request_number = -1").run(), /CHECK constraint failed/);
    db.prepare("UPDATE tasks SET last_request_number = 2, request_number = 2").run();
    assert.throws(() => db.prepare("UPDATE tasks SET request_number = 0").run(), /CHECK constraint failed/);
    db.prepare("UPDATE tasks SET request_number = NULL").run();
    assert.deepEqual(read(), { last_request_number: 2, request_number: null });
    // 新しく作るタスクも 0 と空から始まる
    db.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 2, '0002_テスト', 'spec_writing')").run(project);
    assert.deepEqual({ ...db.prepare("SELECT last_request_number, request_number FROM tasks WHERE number = 2").get() }, { last_request_number: 0, request_number: null });
  } finally {
    db.close();
  }
});
