import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v42: 表も中身も変えずに版だけを上げ、完了確認の状態を知らない前の Kickoff には開かせない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v41 = openDb(file, MIGRATIONS.slice(0, 41));
  const schemaSql = "SELECT type, name, sql FROM sqlite_master ORDER BY type, name";
  const before = v41.prepare(schemaSql).all();
  v41.close();

  const db = openDb(file, MIGRATIONS.slice(0, 42));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 42);
    assert.deepEqual(db.prepare(schemaSql).all(), before);
  } finally {
    db.close();
  }
  assert.throws(() => openDb(file, MIGRATIONS.slice(0, 41)), /対応していない版のため開けません/);
});
