import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v26: レビューの記録を実装後レビューにし（番号はそのまま・出た進行中は中断中）、回ごとの観点をその回の最後の実装後レビューへ移す（記録のない回は足す）。回の列は消す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v25 = openDb(file, MIGRATIONS.slice(0, 25));
  const project = Number(v25.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const created = "2026-10-01T00:00:00.000Z";
  const insertTask = v25.prepare("INSERT INTO tasks (project_id, number, folder, state, round, state_changed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id");
  const insertList = v25.prepare("INSERT INTO task_step_lists (task_id, kind, number, used_at) VALUES (?, 'impl', 1, ?) RETURNING id");
  const insertStep = v25.prepare("INSERT INTO task_steps (task_id, text, position, round, kind, list_id, is_goal, checked_at, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insertReview = v25.prepare(
    "INSERT INTO task_reviews (task_id, review_number, impl_round, status, workplace_kind, worktree_path, finding_count, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
  );
  const viewpoint = (taskId: number, text: string, position: number, round: number, checkedAt: string | null = null) =>
    insertStep.run(taskId, text, position, round, "review", null, 0, checkedAt, checkedAt === null ? null : "ai");

  // 3 回目の実装後レビュー中のタスク: 1 回目に 2 回のレビュー（観点は最後のレビューへ）、2 回目は観点だけ（記録を足す）、3 回目は進行中のレビュー
  const reviewing = Number(insertTask.get(project, 1, "0001_回", "impl_reviewing", 3, "2026-11-10T00:00:00.000Z", created)!.id);
  const list = Number(insertList.get(reviewing, created)!.id);
  insertStep.run(reviewing, "実装の行", 0, 1, "run", list, 1, null, null);
  const r1 = Number(insertReview.get(reviewing, 1, 1, "completed", "main", null, 1, "2026-11-01T00:00:00.000Z", "2026-11-01T01:00:00.000Z")!.id);
  const r2 = Number(insertReview.get(reviewing, 2, 1, "completed", "worktree", "/tmp/wt", 0, "2026-11-02T00:00:00.000Z", "2026-11-02T01:00:00.000Z")!.id);
  const r3 = Number(insertReview.get(reviewing, 3, 3, "in_progress", "main", null, null, "2026-11-10T00:00:00.000Z", null)!.id);
  viewpoint(reviewing, "1 回目 b", 2, 1, "2026-11-02T00:30:00.000Z");
  viewpoint(reviewing, "1 回目 a", 1, 1);
  viewpoint(reviewing, "2 回目", 3, 2, "2026-11-05T00:00:00.000Z");
  viewpoint(reviewing, "3 回目", 4, 3);
  // 指摘と経緯の回の ID は、表を作り直しても残る
  const finding = Number(
    v25.prepare("INSERT INTO task_review_findings (task_id, first_review_id, title, created_by, updated_by) VALUES (?, ?, '指摘', 'ai', 'ai') RETURNING id").get(reviewing, r1)!.id,
  );
  v25.prepare("INSERT INTO task_review_finding_entries (task_id, finding_id, review_id, kind, actor) VALUES (?, ?, ?, 'reported', 'ai'), (?, ?, ?, 'reopened', 'ai')").run(reviewing, finding, r1, reviewing, finding, r3);
  // 進行中のまま実装後レビュー中を出たタスク: 記録は中断中。観点のない回には記録を足さない
  const left = Number(insertTask.get(project, 2, "0002_出た", "implementing", 2, created, created)!.id);
  insertReview.get(left, 1, 1, "in_progress", null, null, null, created, null);
  // いまの回の観点だけがあり、記録のない実装後レビュー中のタスク: 進行中の記録を足す
  const fresh = Number(insertTask.get(project, 3, "0003_新", "impl_reviewing", 1, "2026-11-20T00:00:00.000Z", created)!.id);
  viewpoint(fresh, "観点", 0, 1);
  v25.close();

  const db = openDb(file, MIGRATIONS.slice(0, 26));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 26);
    const reviews = (taskId: number) =>
      db
        .prepare("SELECT id, side, review_number, status, workplace_kind, worktree_path, snapshot, finding_count, started_at, completed_at FROM task_reviews WHERE task_id = ? ORDER BY id")
        .all(taskId)
        .map((r) => [r.side, r.review_number, r.status, r.workplace_kind, r.worktree_path, r.snapshot, r.finding_count, r.started_at, r.completed_at]);
    assert.deepEqual(reviews(reviewing), [
      ["impl", 1, "completed", "main", null, null, 1, "2026-11-01T00:00:00.000Z", "2026-11-01T01:00:00.000Z"],
      ["impl", 2, "completed", "worktree", "/tmp/wt", null, 0, "2026-11-02T00:00:00.000Z", "2026-11-02T01:00:00.000Z"],
      ["impl", 3, "in_progress", "main", null, null, null, "2026-11-10T00:00:00.000Z", null],
      // 記録のなかった 2 回目は、完了・指摘 0 件で、番号はいまの最大の続き（時刻は観点のチェック）
      ["impl", 4, "completed", null, null, null, 0, "2026-11-05T00:00:00.000Z", "2026-11-05T00:00:00.000Z"],
    ]);
    assert.deepEqual(reviews(left), [["impl", 1, "interrupted", null, null, null, null, created, null]]);
    assert.deepEqual(reviews(fresh), [["impl", 1, "in_progress", null, null, null, null, "2026-11-20T00:00:00.000Z", null]]);

    const added = Number(db.prepare("SELECT id FROM task_reviews WHERE task_id = ? AND review_number = 4").get(reviewing)!.id);
    const viewpoints = (taskId: number) =>
      db
        .prepare("SELECT review_id, part, text, position, checked_at, checked_by FROM task_review_viewpoints WHERE task_id = ? ORDER BY review_id, position")
        .all(taskId)
        .map((v) => [v.review_id, v.part, v.text, v.position, v.checked_at, v.checked_by]);
    assert.deepEqual(viewpoints(reviewing), [
      [r2, "code", "1 回目 a", 0, null, null],
      [r2, "code", "1 回目 b", 1, "2026-11-02T00:30:00.000Z", "ai"],
      [r3, "code", "3 回目", 0, null, null],
      [added, "code", "2 回目", 0, "2026-11-05T00:00:00.000Z", "ai"],
    ]);
    assert.equal(viewpoints(fresh).length, 1);

    // 観点の行はステップから消え、回と種類の列もなくなる（リストは必須）
    assert.deepEqual(
      db
        .prepare("SELECT text, list_id, is_goal FROM task_steps ORDER BY id")
        .all()
        .map((s) => [s.text, s.list_id, s.is_goal]),
      [["実装の行", list, 1]],
    );
    const columns = (table: string) =>
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => [c.name, c.notnull]);
    assert.deepEqual(
      columns("task_steps").map(([name]) => name),
      ["id", "task_id", "list_id", "text", "position", "is_goal", "checked_at", "checked_by"],
    );
    assert.equal(columns("task_steps").find(([name]) => name === "list_id")?.[1], 1);
    assert.equal(
      columns("tasks").some(([name]) => name === "round"),
      false,
    );
    assert.equal(
      columns("task_reviews").some(([name]) => name === "impl_round"),
      false,
    );

    assert.equal(db.prepare("SELECT first_review_id FROM task_review_findings WHERE id = ?").get(finding)?.first_review_id, r1);
    assert.deepEqual(
      db
        .prepare("SELECT review_id FROM task_review_finding_entries WHERE finding_id = ? ORDER BY id")
        .all(finding)
        .map((e) => e.review_id),
      [r1, r3],
    );

    // 進行中と中断中は側ごとに 1 つまで。番号は側ごとなので、仕様レビューの 1 回目は別に持てる
    const insert = db.prepare("INSERT INTO task_reviews (task_id, side, review_number, status) VALUES (?, ?, ?, ?)");
    assert.throws(() => insert.run(reviewing, "impl", 5, "interrupted"), /UNIQUE/);
    insert.run(reviewing, "spec", 1, "interrupted");
    assert.throws(() => insert.run(reviewing, "spec", 1, "completed"), /UNIQUE/);
    // 観点はレビューと一緒に消える
    db.prepare("DELETE FROM task_reviews WHERE id = ?").run(r2);
    assert.equal(viewpoints(reviewing).filter(([review]) => review === r2).length, 0);
  } finally {
    db.close();
  }
});
