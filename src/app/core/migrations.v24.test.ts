import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v24: v23 の DB のタスクの状態と状態の記録を 16 個の状態へ割り当て、再レビューが要るレビュー待ちは実装後レビュー修正済みにして needs_re_review の列を消す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v23 = openDb(file, MIGRATIONS.slice(0, 23));
  const project = Number(v23.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const insertTask = v23.prepare("INSERT INTO tasks (project_id, number, folder, state, needs_re_review) VALUES (?, ?, ?, ?, ?) RETURNING id");
  const insertEvent = v23.prepare("INSERT INTO task_events (task_id, kind, actor, detail) VALUES (?, ?, 'ai', ?)");
  const move = (taskId: number, from: string, to: string, reason: string | null = null) => insertEvent.run(taskId, "state", JSON.stringify({ from, to, reason }));

  // 古い 9 個の状態のタスク（再レビューの印は付けない）と、印の付いたレビュー待ち・印の残った完了
  const old = ["considering", "ready", "running", "review_waiting", "reviewing", "confirming", "review_fixing", "done", "cancelled"];
  for (const [i, state] of old.entries()) insertTask.get(project, i + 1, `000${i + 1}_${state}`, state, 0);
  const fixed = Number(insertTask.get(project, 10, "0010_再レビュー待ち", "review_waiting", 1)!.id);
  insertTask.get(project, 11, "0011_印の残った完了", "done", 1);

  // 記録: 修正中から入ったレビュー待ちは、入った行も出た行も実装後レビュー修正済み。ほかの記録の行を挟んでも、直前の状態の行で見分ける
  move(fixed, "considering", "ready");
  move(fixed, "ready", "running");
  move(fixed, "running", "review_waiting");
  move(fixed, "review_waiting", "reviewing");
  move(fixed, "reviewing", "confirming");
  move(fixed, "confirming", "review_fixing");
  move(fixed, "review_fixing", "review_waiting");
  insertEvent.run(fixed, "imported", JSON.stringify({ from_backup: false }));
  move(fixed, "review_waiting", "reviewing");
  move(fixed, "reviewing", "confirming");
  move(fixed, "confirming", "review_fixing");
  move(fixed, "review_fixing", "review_waiting");
  move(fixed, "review_waiting", "cancelled", "やめる");
  v23.close();

  const db = openDb(file, MIGRATIONS.slice(0, 24));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 24);
    assert.deepEqual(
      db.prepare("SELECT state FROM tasks ORDER BY number").all().map((r) => r.state),
      [
        "spec_writing",
        "impl_waiting",
        "implementing",
        "impl_review_waiting",
        "impl_reviewing",
        "impl_review_checking",
        "impl_review_fixing",
        "done",
        "cancelled",
        "impl_review_fixed",
        "done",
      ],
    );
    assert.deepEqual(
      db
        .prepare("SELECT kind, detail FROM task_events WHERE task_id = ? ORDER BY id")
        .all(fixed)
        .map((r) => [r.kind, JSON.parse(String(r.detail))]),
      [
        ["state", { from: "spec_writing", to: "impl_waiting", reason: null }],
        ["state", { from: "impl_waiting", to: "implementing", reason: null }],
        ["state", { from: "implementing", to: "impl_review_waiting", reason: null }],
        ["state", { from: "impl_review_waiting", to: "impl_reviewing", reason: null }],
        ["state", { from: "impl_reviewing", to: "impl_review_checking", reason: null }],
        ["state", { from: "impl_review_checking", to: "impl_review_fixing", reason: null }],
        ["state", { from: "impl_review_fixing", to: "impl_review_fixed", reason: null }],
        ["imported", { from_backup: false }],
        ["state", { from: "impl_review_fixed", to: "impl_reviewing", reason: null }],
        ["state", { from: "impl_reviewing", to: "impl_review_checking", reason: null }],
        ["state", { from: "impl_review_checking", to: "impl_review_fixing", reason: null }],
        ["state", { from: "impl_review_fixing", to: "impl_review_fixed", reason: null }],
        ["state", { from: "impl_review_fixed", to: "cancelled", reason: "やめる" }],
      ],
    );
    const columns = db.prepare("PRAGMA table_info(tasks)").all().map((c) => c.name);
    assert.equal(columns.includes("needs_re_review"), false);
    assert.equal(columns.includes("state"), true);
  } finally {
    db.close();
  }
});
