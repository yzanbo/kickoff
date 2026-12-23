import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

type Row = Record<string, unknown>;

test("移行 v45: 定型文の範囲のタグを同じ名前のグループにし、先頭でないタグとして付いていたプロジェクトは 1 つずつ足す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v43 = openDb(file, MIGRATIONS.slice(0, 43));
  const project = (name: string, tags: string[], position: number) =>
    Number(v43.prepare("INSERT INTO projects (name, repo_path, provider, hue, tags, position) VALUES (?, ?, 'claude', 0, ?, ?)").run(name, `/repo/${name}`, JSON.stringify(tags), position).lastInsertRowid);
  const a = project("A", ["仕事", "急ぎ"], 1);
  const b = project("B", ["仕事"], 2);
  const c = project("C", ["急ぎ", "仕事"], 3);
  const d = project("D", ["個人", "旧"], 4);
  const scope = v43.prepare("INSERT INTO snippet_scopes (snippet_id, project_id, tag) VALUES (?, ?, ?)");
  const snippet = (label: string, projects: number[], tags: string[], all = 0) => {
    const id = Number(v43.prepare("INSERT INTO snippets (all_projects, label, text, position) VALUES (?, ?, 'x', 0)").run(all, label).lastInsertRowid);
    for (const p of projects) scope.run(id, p, null);
    for (const t of tags) scope.run(id, null, t);
  };
  snippet("すべて", [], [], 1);
  snippet("仕事", [b], ["仕事"]);
  snippet("急ぎ", [a], ["急ぎ"]);
  // どのプロジェクトの先頭でもないタグ（グループはできない）
  snippet("旧", [], ["旧"]);
  // どのプロジェクトにも付いていないタグ
  snippet("ない", [], ["付いていない"]);
  v43.close();

  const db = openDb(file, MIGRATIONS.slice(0, 45));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 45);
    const rows = db.prepare("SELECT s.label, r.project_id, g.name AS group_name FROM snippets s LEFT JOIN snippet_scopes r ON r.snippet_id = s.id LEFT JOIN project_groups g ON g.id = r.project_group_id ORDER BY s.id, r.rowid").all() as Row[];
    assert.deepEqual(rows.map((r) => [r.label, r.project_id, r.group_name]), [
      ["すべて", null, null],
      ["仕事", b, null],
      ["仕事", null, "仕事"],
      ["仕事", c, null],
      // A はもう範囲にあるので重ねない
      ["急ぎ", a, null],
      ["急ぎ", null, "急ぎ"],
      ["旧", d, null],
      // 使うプロジェクトなしで残る
      ["ない", null, null],
    ]);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    // 1 行にプロジェクトかグループのどちらか 1 つ。同じグループは 2 回持たない
    const group = Number((db.prepare("SELECT id FROM project_groups WHERE name = '仕事'").get() as Row).id);
    const insert = db.prepare("INSERT INTO snippet_scopes (snippet_id, project_id, project_group_id) VALUES (2, ?, ?)");
    assert.throws(() => insert.run(a, group), /CHECK constraint failed/);
    assert.throws(() => insert.run(null, null), /CHECK constraint failed/);
    assert.throws(() => insert.run(null, group), /UNIQUE constraint failed/);
    // グループを消すと、その行だけが消える
    db.prepare("DELETE FROM project_groups WHERE id = ?").run(group);
    assert.deepEqual((db.prepare("SELECT project_id, project_group_id FROM snippet_scopes WHERE snippet_id = 2 ORDER BY rowid").all() as Row[]).map((r) => [r.project_id, r.project_group_id]), [[b, null], [c, null]]);
  } finally {
    db.close();
  }
});
