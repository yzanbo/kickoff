import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v40: 表も中身も変えずに版だけを上げ、完了確認の状態を知らない前の Kickoff には開かせない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v39 = openDb(file, MIGRATIONS.slice(0, 39));
  const schemaSql = "SELECT type, name, sql FROM sqlite_master ORDER BY type, name";
  const before = v39.prepare(schemaSql).all();
  v39.close();

  const db = openDb(file, MIGRATIONS.slice(0, 40));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 40);
    assert.deepEqual(db.prepare(schemaSql).all(), before);
  } finally {
    db.close();
  }
  assert.throws(() => openDb(file, MIGRATIONS.slice(0, 39)), /対応していない版のため開けません/);
});
