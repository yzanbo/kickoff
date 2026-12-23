import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v45: できなかった後片付けの行を残したまま、フォルダのないもの（GitHub 側のブランチだけ）も入れられるようにする", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v44 = openDb(file, MIGRATIONS.slice(0, 44));
  const project = Number(v44.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const put = "INSERT INTO worktree_cleanup_leftovers (id, project_id, path, branch, steps, created_at) VALUES (?, ?, ?, ?, ?, ?)";
  const rowsSql = "SELECT * FROM worktree_cleanup_leftovers ORDER BY id";
  v44.prepare(put).run("c1", project, "/tmp/p-worktrees/a", "a", '["pull"]', "2026-12-01T00:00:00.000Z");
  v44.prepare(put).run("c2", project, "/tmp/p-worktrees/b", null, '["docker","remote"]', "2026-12-02T00:00:00.000Z");
  const before = v44.prepare(rowsSql).all();
  v44.close();

  const db = openDb(file, MIGRATIONS.slice(0, 45));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 45);
    assert.deepEqual(db.prepare(rowsSql).all(), before);
    db.prepare(put).run("c3", project, null, "feat", '["remote"]', "2026-12-03T00:00:00.000Z");
    // フォルダもブランチもない行は、何の後片付けか分からない
    assert.throws(() => db.prepare(put).run("c4", project, null, null, "[]", "2026-12-03T00:00:00.000Z"), /CHECK constraint failed/);
    assert.throws(() => db.prepare(put).run("c4", project, "", "feat", "[]", "2026-12-03T00:00:00.000Z"), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.deepEqual(db.prepare(rowsSql).all(), []);
  } finally {
    db.close();
  }
});
