import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v36: 観点と指摘の経緯に task_id の索引を足し、タスクごとの読み出しは索引で読む（並べ直さない）。タスクを消すと子の行も消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v35 = openDb(file, MIGRATIONS.slice(0, 35));
  const id = (sql: string, ...params: (number | string)[]) => Number(v35.prepare(`${sql} RETURNING id`).get(...params)!.id);
  const project = id("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1)");
  const task = id("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'impl_review_checking')", project);
  const review = id("INSERT INTO task_reviews (task_id, side, review_number, status) VALUES (?, 'impl', 1, 'completed')", task);
  id("INSERT INTO task_review_viewpoints (task_id, review_id, part, text, position) VALUES (?, ?, 'code', '型を見る', 0)", task, review);
  const finding = id("INSERT INTO task_review_findings (task_id, first_review_id, title, created_by, updated_by) VALUES (?, ?, '指摘', 'ai', 'ai')", task, review);
  id("INSERT INTO task_review_finding_entries (task_id, finding_id, review_id, kind, actor) VALUES (?, ?, ?, 'reported', 'ai')", task, finding, review);
  v35.close();

  const db = openDb(file, MIGRATIONS.slice(0, 36));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 36);
    const plan = (sql: string) =>
      db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(task)
        .map((r) => String(r.detail))
        .join("\n");
    // 店（tables.ts）と同じ並びで読む
    const viewpoints = plan("SELECT * FROM task_review_viewpoints WHERE task_id = ? ORDER BY review_id, position, id");
    assert.match(viewpoints, /USING INDEX idx_task_review_viewpoints_task/);
    assert.doesNotMatch(viewpoints, /TEMP B-TREE/);
    const entries = plan("SELECT * FROM task_review_finding_entries WHERE task_id = ? ORDER BY id");
    assert.match(entries, /USING INDEX idx_task_review_finding_entries_task/);
    assert.doesNotMatch(entries, /TEMP B-TREE/);

    db.prepare("DELETE FROM tasks WHERE id = ?").run(task);
    const count = (table: string) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
    assert.deepEqual(
      ["task_reviews", "task_review_viewpoints", "task_review_findings", "task_review_finding_entries"].map(count),
      [0, 0, 0, 0],
    );
  } finally {
    db.close();
  }
});
