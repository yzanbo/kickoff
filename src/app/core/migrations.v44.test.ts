import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

type Row = Record<string, unknown>;

test("移行 v44: 先頭のタグをプロジェクトのグループにする。アーカイブ・ゴミ箱のプロジェクトにも所属を付け、タグのないものは入れない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v43 = openDb(file, MIGRATIONS.slice(0, 43));
  const add = v43.prepare("INSERT INTO projects (name, repo_path, provider, hue, tags, position, archived_at, trashed_at) VALUES (?, ?, 'claude', 0, ?, ?, ?, ?)");
  const project = (name: string, tags: string[], position: number, at: { archived?: string; trashed?: string } = {}) => add.run(name, `/repo/${name}`, JSON.stringify(tags), position, at.archived ?? null, at.trashed ?? null);
  project("A", ["仕事", "急ぎ"], 1);
  project("B", ["仕事"], 2);
  project("なし", [], 3);
  project("しまった", ["個人"], 4, { archived: "2026-01-01T00:00:00.000Z" });
  project("ゴミ箱", ["旧案件"], 5, { trashed: "2026-01-01T00:00:00.000Z" });
  v43.close();

  const db = openDb(file, MIGRATIONS.slice(0, 44));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 44);
    const groups = db.prepare("SELECT name, position FROM project_groups ORDER BY position").all() as Row[];
    assert.deepEqual(groups.map((g) => g.position), [1, 2, 3]);
    // 先頭でないタグ「急ぎ」はグループにしない
    assert.deepEqual(new Set(groups.map((g) => g.name)), new Set(["仕事", "個人", "旧案件"]));
    const members = db.prepare("SELECT p.name, g.name AS group_name FROM projects p LEFT JOIN project_groups g ON g.id = p.group_id ORDER BY p.id").all() as Row[];
    assert.deepEqual(members.map((m) => [m.name, m.group_name]), [["A", "仕事"], ["B", "仕事"], ["なし", null], ["しまった", "個人"], ["ゴミ箱", "旧案件"]]);
    // 画面が覚えていたタグの並び順は、まだ受け取っていない
    assert.deepEqual((db.prepare("SELECT id, ungrouped_position, tag_order_pending FROM project_group_layout").all() as Row[]).map((r) => ({ ...r })), [{ id: 1, ungrouped_position: null, tag_order_pending: 1 }]);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    // 同じ名前は入らず、グループを消すとプロジェクトは No Project Group に戻る。消したグループの ID は使い回さない
    assert.throws(() => db.prepare("INSERT INTO project_groups (name, position) VALUES ('仕事', 9)").run(), /UNIQUE constraint failed/);
    const last = Number((db.prepare("SELECT max(id) AS id FROM project_groups").get() as Row).id);
    db.prepare("DELETE FROM project_groups").run();
    assert.equal((db.prepare("SELECT count(*) AS n FROM projects WHERE group_id IS NOT NULL").get() as Row).n, 0);
    assert.equal(Number(db.prepare("INSERT INTO project_groups (name, position) VALUES ('新しい', 1)").run().lastInsertRowid), last + 1);
  } finally {
    db.close();
  }
});

test("移行 v44: タグが 1 つもなければグループは作らず、タグの並び順も待たない", () => {
  const db = openDb(path.join(tempDir(), DB_FILE), MIGRATIONS.slice(0, 44));
  try {
    assert.equal((db.prepare("SELECT count(*) AS n FROM project_groups").get() as Row).n, 0);
    assert.equal((db.prepare("SELECT tag_order_pending FROM project_group_layout").get() as Row).tag_order_pending, 0);
  } finally {
    db.close();
  }
});
