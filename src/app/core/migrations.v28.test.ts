import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v28: 保存していた「調べる」（research）の頼み方の文だけを消し、ほかの種類の文はそのまま残す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v27 = openDb(file, MIGRATIONS.slice(0, 27));
  const project = Number(v27.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const insert = v27.prepare("INSERT INTO task_prompts (project_id, kind, text) VALUES (?, ?, ?)");
  insert.run(project, "research", "調べて {番号}");
  insert.run(project, "execute", "実行して {番号}");
  insert.run(project, "review_fix", "直して {番号}");
  v27.close();

  const db = openDb(file, MIGRATIONS.slice(0, 28));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 28);
    const rows = db.prepare("SELECT kind, text FROM task_prompts ORDER BY kind").all() as { kind: string; text: string }[];
    assert.deepEqual(
      rows.map((r) => [r.kind, r.text]),
      [
        ["execute", "実行して {番号}"],
        ["review_fix", "直して {番号}"],
      ],
    );
  } finally {
    db.close();
  }
});
