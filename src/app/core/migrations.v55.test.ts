import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v55: 前からある録音はゴミ箱に入れていないことにし、消えたフォルダの覚えはプロジェクトを消すと一緒に消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v54 = openDb(file, MIGRATIONS.slice(0, 54));
  v54.prepare("INSERT INTO meeting_recordings (place, note_path, state, method, language, model, source) VALUES ('common', '前.md', 'done', 'macos', 'ja', 'm', '{}')").run();
  v54.prepare("INSERT INTO projects (id, name, repo_path, provider, hue, position) VALUES (1, 'a', '/a', 'claude', 0, 1)").run();
  v54.close();

  const db = openDb(file, MIGRATIONS.slice(0, 55));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 55);
    assert.deepEqual({ ...db.prepare("SELECT trashed FROM meeting_recordings").get() }, { trashed: 0 });
    assert.throws(() => db.prepare("UPDATE meeting_recordings SET trashed = 2").run(), /CHECK constraint failed/);
    const insert = db.prepare("INSERT INTO note_missing_folders (project_id, area, path, lost) VALUES (1, 'notes', ?, ?)");
    insert.run("_tasks", '["_tasks/0001_a"]');
    assert.throws(() => insert.run("_tasks", "[]"), /UNIQUE constraint failed/);
    assert.throws(() => insert.run("別", "{}"), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = 1").run();
    assert.deepEqual({ ...db.prepare("SELECT count(*) AS n FROM note_missing_folders").get() }, { n: 0 });
  } finally {
    db.close();
  }
});
