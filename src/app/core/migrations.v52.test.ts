import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v52: いまあるチャットを残したまま、ultracode（オフ）とワークフローの規模（指定しない）の列を足す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v51 = openDb(file, MIGRATIONS.slice(0, 51));
  const project = Number(v51.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v51.prepare("INSERT INTO chats (project_id, provider, title, status, permission_mode) VALUES (?, 'claude', 'c', 'completed', 'default')").run(project);
  const before = v51.prepare("SELECT * FROM chats").get();
  v51.close();

  const db = openDb(file, MIGRATIONS.slice(0, 52));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 52);
    assert.deepEqual({ ...db.prepare("SELECT * FROM chats").get() }, { ...before, ultracode: 0, workflow_size: null });
    assert.throws(() => db.prepare("UPDATE chats SET ultracode = 2").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});
