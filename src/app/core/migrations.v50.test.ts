import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

type Row = Record<string, unknown>;

test("移行 v50: v47 の DB から続けて流すと、タグをグループと定型文の範囲に移したあとで列を消し、ほかの項目は変えない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v47 = openDb(file, MIGRATIONS.slice(0, 47));
  v47.prepare("INSERT INTO projects (name, repo_path, provider, hue, tags, position, pinned) VALUES ('A', '/repo/A', 'claude', 200, '[\"仕事\",\"急ぎ\"]', 1, 1)").run();
  v47.close();

  const db = openDb(file, MIGRATIONS.slice(0, 50));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 50);
    assert.ok(!(db.prepare("PRAGMA table_info(projects)").all() as Row[]).some((c) => c.name === "tags"));
    const project = db.prepare("SELECT p.name, p.repo_path, p.hue, p.pinned, g.name AS group_name FROM projects p JOIN project_groups g ON g.id = p.group_id").get() as Row;
    assert.deepEqual({ ...project }, { name: "A", repo_path: "/repo/A", hue: 200, pinned: 1, group_name: "仕事" });
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
