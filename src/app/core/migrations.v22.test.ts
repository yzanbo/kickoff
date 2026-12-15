import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v22: v21 の DB を開くと task_github_links が作られ、ホスト・リポジトリ・種類・番号の一意制約が働く", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v21 = openDb(file, MIGRATIONS.slice(0, 21));
  const project = Number(v21.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v21.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'considering') RETURNING id").get(project)!.id);
  v21.close();

  const db = openDb(file, MIGRATIONS.slice(0, 22));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 22);
    const insert = db.prepare(
      "INSERT INTO task_github_links (task_id, host, repo, repo_key, kind, number, url, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    insert.run(task, "github.com", "Owner/Repo", "owner/repo", "pr", 42, "https://github.com/Owner/Repo/pull/42", 0);
    assert.throws(() => insert.run(task, "github.com", "owner/repo", "owner/repo", "pr", 42, "https://github.com/owner/repo/pull/42", 1));
    // 別リポジトリの同じ番号・同じリポジトリの Issue は別件として登録できる
    insert.run(task, "github.com", "owner/other", "owner/other", "pr", 42, "https://github.com/owner/other/pull/42", 1);
    insert.run(task, "github.com", "Owner/Repo", "owner/repo", "issue", 42, "https://github.com/Owner/Repo/issues/42", 2);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM task_github_links WHERE task_id = ?").get(task) as { n: number }).n, 3);
  } finally {
    db.close();
  }
});
