import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v46: いまあるタスクを変えずに、ブランチの記録の表を足す（タスクと名前で 1 行・追いかけ先は 2 つそろうかどちらもない・タスクを消すと消える）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v45 = openDb(file, MIGRATIONS.slice(0, 45));
  const project = Number(v45.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v45.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_a', 'done') RETURNING id").get(project)!.id);
  const before = v45.prepare("SELECT * FROM tasks").all();
  v45.close();

  const db = openDb(file, MIGRATIONS.slice(0, 46));
  try {
    assert.deepEqual(db.prepare("SELECT * FROM tasks").all(), before);
    assert.deepEqual(db.prepare("SELECT * FROM task_branches").all(), []);
    const put = (name: string, remote: string | null, remoteBranch: string | null) =>
      db.prepare("INSERT INTO task_branches (task_id, name, remote, remote_branch, recorded_at) VALUES (?, ?, ?, ?, '2026-12-01T00:00:00.000Z')").run(task, name, remote, remoteBranch);
    put("feat", "origin", "feat");
    put("local", null, null);
    assert.throws(() => put("feat", null, null), /UNIQUE constraint failed/);
    assert.throws(() => put("half", "origin", null), /CHECK constraint failed/);
    assert.throws(() => put("", null, null), /CHECK constraint failed/);
    db.prepare("DELETE FROM tasks WHERE id = ?").run(task);
    assert.deepEqual(db.prepare("SELECT * FROM task_branches").all(), []);
  } finally {
    db.close();
  }
});
