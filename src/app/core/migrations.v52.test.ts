import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v52: いまあるタスクを待ちなしのまま残し、完了待ちの表を足す（同じ相手は 1 行・空の理由は入らない・相手がなくても残り、待つ側を消すと消える）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v51 = openDb(file, MIGRATIONS.slice(0, 51));
  const project = Number(v51.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v51.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_a', 'done') RETURNING id").get(project)!.id);
  const before = v51.prepare("SELECT * FROM tasks").all();
  v51.close();

  const db = openDb(file, MIGRATIONS.slice(0, 52));
  try {
    assert.deepEqual({ ...db.prepare("SELECT * FROM tasks").get() }, { ...before[0], waits_ended_at: null });
    assert.deepEqual(db.prepare("SELECT * FROM task_waits").all(), []);
    const put = (target: number, reason: string | null) =>
      db.prepare("INSERT INTO task_waits (task_id, target_number, reason, created_at) VALUES (?, ?, ?, '2026-12-01T00:00:00.000Z')").run(task, target, reason);
    put(99, "まだない相手");
    put(2, null);
    assert.throws(() => put(2, null), /UNIQUE constraint failed/);
    assert.throws(() => put(3, ""), /CHECK constraint failed/);
    assert.throws(() => put(0, null), /CHECK constraint failed/);
    db.prepare("DELETE FROM tasks WHERE id = ?").run(task);
    assert.deepEqual(db.prepare("SELECT * FROM task_waits").all(), []);
  } finally {
    db.close();
  }
});
