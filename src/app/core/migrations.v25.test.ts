import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v25: 実行のステップを回ごとに「実装 N」へ移し（ステップのない回は飛ばして詰める）、いちばん下の行を完了条件にする。仕様作成の下書きは確定前、レビューの観点は回のまま。いまのリストは、いまの回のリスト", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v24 = openDb(file, MIGRATIONS.slice(0, 24));
  const project = Number(v24.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const created = "2026-10-01T00:00:00.000Z";
  const insertTask = v24.prepare("INSERT INTO tasks (project_id, number, folder, state, round, steps_confirmed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id");
  const insertStep = v24.prepare("INSERT INTO task_steps (task_id, text, position, round, kind, checked_at, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const add = (taskId: number, text: string, position: number, round: number, kind = "run", checkedAt: string | null = null) =>
    insertStep.run(taskId, text, position, round, kind, checkedAt, checkedAt === null ? null : "ai");

  // 3 回目のタスク: 1 回目に実行のステップ（チェックの順は並びと逆）、2 回目はレビューの観点だけ、3 回目に実行とレビューの観点（足した順は並びと逆）
  const reviewing = Number(insertTask.get(project, 1, "0001_回", "impl_reviewing", 3, "2026-11-05T00:00:00.000Z", created)!.id);
  add(reviewing, "前 a", 1, 1, "run", "2026-11-02T00:00:00.000Z");
  add(reviewing, "前 b", 2, 1, "run", "2026-11-01T00:00:00.000Z");
  add(reviewing, "観点 2", 3, 2, "review");
  add(reviewing, "いま b", 5, 3);
  add(reviewing, "いま a", 4, 3, "run", "2026-11-06T00:00:00.000Z");
  add(reviewing, "観点 3", 6, 3, "review");
  // 仕様作成のタスク: 確定の記録が残っていても、いまの回の下書きは確定前。チェックのない前の回は、タスクを作った時刻で確定済み
  const writing = Number(insertTask.get(project, 2, "0002_下書き", "spec_writing", 2, "2026-11-01T00:00:00.000Z", created)!.id);
  add(writing, "前", 1, 1);
  add(writing, "下書き", 2, 2);
  // ステップのないタスクにはリストを作らない
  insertTask.get(project, 3, "0003_空", "implementing", 1, "2026-11-01T00:00:00.000Z", created);
  v24.close();

  const db = openDb(file, MIGRATIONS.slice(0, 25));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 25);
    assert.deepEqual(
      db
        .prepare("SELECT t.number AS task, l.kind, l.number, l.finding_count, l.created_at, l.used_at, l.confirmed_at FROM task_step_lists l JOIN tasks t ON t.id = l.task_id ORDER BY l.id")
        .all()
        .map((r) => [r.task, r.kind, r.number, r.finding_count, r.created_at, r.used_at, r.confirmed_at]),
      [
        [1, "impl", 1, null, created, created, "2026-11-01T00:00:00.000Z"],
        [1, "impl", 2, null, created, created, "2026-11-05T00:00:00.000Z"],
        [2, "impl", 1, null, created, created, created],
        [2, "impl", 2, null, created, created, null],
      ],
    );
    // いまのリスト（最後に使い始めたもの。同じ時刻なら後に作ったもの）は、いまの回のリスト
    const current = (taskId: number) => db.prepare("SELECT number FROM task_step_lists WHERE task_id = ? ORDER BY used_at DESC, id DESC LIMIT 1").get(taskId)?.number;
    assert.deepEqual([current(reviewing), current(writing)], [2, 2]);
    const rows = (taskId: number) =>
      db
        .prepare("SELECT s.text, s.round, s.kind, l.number AS list, s.is_goal FROM task_steps s LEFT JOIN task_step_lists l ON l.id = s.list_id WHERE s.task_id = ? ORDER BY s.position")
        .all(taskId)
        .map((r) => [r.text, r.round, r.kind, r.list, r.is_goal]);
    assert.deepEqual(rows(reviewing), [
      ["前 a", 1, "run", 1, 0],
      ["前 b", 1, "run", 1, 1],
      ["観点 2", 2, "review", null, 0],
      ["いま a", 3, "run", 2, 0],
      ["いま b", 3, "run", 2, 1],
      ["観点 3", 3, "review", null, 0],
    ]);
    assert.deepEqual(rows(writing), [
      ["前", 1, "run", 1, 1],
      ["下書き", 2, "run", 2, 1],
    ]);
    // 確定の時刻はリストへ移したので、タスクの列は消す
    assert.equal(
      db
        .prepare("PRAGMA table_info(tasks)")
        .all()
        .some((c) => c.name === "steps_confirmed_at"),
      false,
    );
    // 完了条件は 1 つのリストに 1 つ（索引で守る）。リストを持たないレビューの観点には付けられない
    assert.throws(() => db.prepare("UPDATE task_steps SET is_goal = 1 WHERE text = '前 a'").run(), /UNIQUE/);
    assert.throws(() => db.prepare("UPDATE task_steps SET is_goal = 1 WHERE text = '観点 3'").run(), /CHECK/);
  } finally {
    db.close();
  }
});
