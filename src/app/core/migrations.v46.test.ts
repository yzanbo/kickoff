import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v46: 表も中身も変えずに版だけを上げ、設計の状態を知らない前の Kickoff には開かせない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v45 = openDb(file, MIGRATIONS.slice(0, 45));
  const schemaSql = "SELECT type, name, sql FROM sqlite_master ORDER BY type, name";
  const before = v45.prepare(schemaSql).all();
  v45.close();

  const db = openDb(file, MIGRATIONS.slice(0, 46));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 46);
    assert.deepEqual(db.prepare(schemaSql).all(), before);
  } finally {
    db.close();
  }
  assert.throws(() => openDb(file, MIGRATIONS.slice(0, 45)), /対応していない版のため開けません/);
});
