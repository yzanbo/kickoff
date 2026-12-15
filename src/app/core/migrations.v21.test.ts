import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v21: v20 の DB の reviewing → confirming 記録から完了したレビューの回を引き継ぎ、レビュー中のタスクには進行中の回を作る", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v20 = openDb(file, MIGRATIONS.slice(0, 20));
  const project = Number(v20.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const insertTask = v20.prepare("INSERT INTO tasks (project_id, number, folder, state, round, state_changed_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id");
  const insertEvent = v20.prepare("INSERT INTO task_events (task_id, kind, actor, detail, created_at) VALUES (?, 'state', 'ai', ?, ?)");

  // タスク 1: 2 回レビュー完了（1 回目は実装 1 回目、検討中へ戻して 2 回目は実装 2 回目）
  const t1 = Number(insertTask.get(project, 1, "0001_複数レビュー", "confirming", 2, "2026-12-05T00:00:00Z")!.id);
  insertEvent.run(t1, JSON.stringify({ from: "review_waiting", to: "reviewing", reason: null }), "2026-12-01T00:00:00Z");
  insertEvent.run(t1, JSON.stringify({ from: "reviewing", to: "confirming", reason: null }), "2026-12-01T01:00:00Z");
  insertEvent.run(t1, JSON.stringify({ from: "confirming", to: "considering", reason: null }), "2026-12-02T00:00:00Z");
  insertEvent.run(t1, JSON.stringify({ from: "review_waiting", to: "reviewing", reason: null }), "2026-12-04T00:00:00Z");
  insertEvent.run(t1, JSON.stringify({ from: "reviewing", to: "confirming", reason: null }), "2026-12-05T00:00:00Z");

  // タスク 2: 1 回完了 + 現在 2 回目のレビュー中
  const t2 = Number(insertTask.get(project, 2, "0002_レビュー中", "reviewing", 1, "2026-12-06T00:00:00Z")!.id);
  insertEvent.run(t2, JSON.stringify({ from: "reviewing", to: "confirming", reason: null }), "2026-12-03T00:00:00Z");
  insertEvent.run(t2, JSON.stringify({ from: "review_waiting", to: "reviewing", reason: null }), "2026-12-06T00:00:00Z");

  // タスク 3: レビュー履歴なし（確認待ちの開き直しだけでは増えない）
  const t3 = Number(insertTask.get(project, 3, "0003_未レビュー", "confirming", 1, "2026-12-07T00:00:00Z")!.id);
  insertEvent.run(t3, JSON.stringify({ from: "done", to: "confirming", reason: null }), "2026-12-07T00:00:00Z");
  v20.close();

  const db = openDb(file, MIGRATIONS.slice(0, 21));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 21);

    const reviewsOf = (taskId: number) =>
      db
        .prepare("SELECT review_number, impl_round, status, workplace_kind, worktree_path, finding_count, completed_at FROM task_reviews WHERE task_id = ? ORDER BY review_number")
        .all(taskId)
        .map((r) => ({ ...r }));

    assert.deepEqual(reviewsOf(t1), [
      { review_number: 1, impl_round: 1, status: "completed", workplace_kind: null, worktree_path: null, finding_count: null, completed_at: "2026-12-01T01:00:00Z" },
      { review_number: 2, impl_round: 2, status: "completed", workplace_kind: null, worktree_path: null, finding_count: null, completed_at: "2026-12-05T00:00:00Z" },
    ]);
    assert.deepEqual(reviewsOf(t2), [
      { review_number: 1, impl_round: 1, status: "completed", workplace_kind: null, worktree_path: null, finding_count: null, completed_at: "2026-12-03T00:00:00Z" },
      { review_number: 2, impl_round: 1, status: "in_progress", workplace_kind: null, worktree_path: null, finding_count: null, completed_at: null },
    ]);
    assert.deepEqual(reviewsOf(t3), []);
    assert.equal((db.prepare("SELECT needs_re_review FROM tasks WHERE id = ?").get(t1) as { needs_re_review: number }).needs_re_review, 0);
  } finally {
    db.close();
  }
});
