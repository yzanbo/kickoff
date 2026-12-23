import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v51: いまあるワークツリーの行を残したまま、新しいブランチの元の表を足す（リポジトリとブランチの組ごとに 1 行。プロジェクトを消すと消える）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v50 = openDb(file, MIGRATIONS.slice(0, 50));
  const project = Number(v50.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v50.prepare("INSERT INTO worktrees (path, project_id, hue) VALUES ('/tmp/p-worktrees/a', ?, 30)").run(project);
  const worktreesSql = "SELECT * FROM worktrees";
  const before = v50.prepare(worktreesSql).all();
  v50.close();

  const db = openDb(file, MIGRATIONS.slice(0, 51));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 51);
    assert.deepEqual(db.prepare(worktreesSql).all(), before);
    const put = db.prepare("INSERT INTO worktree_bases (repo, branch, project_id, base_ref, base_sha, in_default, merged) VALUES (?, ?, ?, ?, ?, ?, ?)");
    put.run("/tmp/p/.git", "a", project, "refs/heads/main", "abc", 1, null);
    put.run("/tmp/q/.git", "a", project, "refs/remotes/origin/main", "abc", 0, '{"number":1}');
    assert.throws(() => put.run("/tmp/p/.git", "a", project, "refs/heads/main", "abc", 1, null), /UNIQUE constraint failed/);
    assert.throws(() => put.run("/tmp/p/.git", "b", project, "main", "abc", 1, null), /CHECK constraint failed/);
    assert.throws(() => put.run("/tmp/p/.git", "b", project, "refs/heads/main", "abc", 2, null), /CHECK constraint failed/);
    assert.throws(() => put.run("/tmp/p/.git", "b", project, "refs/heads/main", "abc", 1, "[]"), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.equal(db.prepare("SELECT count(*) AS n FROM worktree_bases").get()!.n, 0);
  } finally {
    db.close();
  }
});
