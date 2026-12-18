import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v32: タスクに一続きの作業の印の表を足し（いまのタスクは印なし）、同じ印は 1 つだけ・空の ID は断り、タスクを消したら消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v31 = openDb(file, MIGRATIONS.slice(0, 31));
  const project = Number(v31.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v31.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_印', 'implementing') RETURNING id").get(project)!.id);
  v31.close();

  const db = openDb(file, MIGRATIONS.slice(0, 32));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 32);
    const marks = () => db.prepare("SELECT chain_id FROM task_work_chains WHERE task_id = ? ORDER BY chain_id").all(task).map((r) => r.chain_id);
    assert.deepEqual(marks(), []);
    db.prepare("INSERT INTO task_work_chains (task_id, chain_id) VALUES (?, 'c1'), (?, 'c2')").run(task, task);
    assert.throws(() => db.prepare("INSERT INTO task_work_chains (task_id, chain_id) VALUES (?, 'c1')").run(task), /UNIQUE constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO task_work_chains (task_id, chain_id) VALUES (?, '')").run(task), /CHECK constraint failed/);
    assert.deepEqual(marks(), ["c1", "c2"]);
    db.prepare("DELETE FROM tasks WHERE id = ?").run(task);
    assert.deepEqual(marks(), []);
  } finally {
    db.close();
  }
});
