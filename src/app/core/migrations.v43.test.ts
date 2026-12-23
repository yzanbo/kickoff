import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v43: 表も中身も変えずに版だけを上げ、ゴミ箱の種類「ブランチ」を知らない前の Kickoff には開かせない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v42 = openDb(file, MIGRATIONS.slice(0, 42));
  const schemaSql = "SELECT type, name, sql FROM sqlite_master ORDER BY type, name";
  const before = v42.prepare(schemaSql).all();
  v42.close();

  const db = openDb(file, MIGRATIONS.slice(0, 43));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 43);
    assert.deepEqual(db.prepare(schemaSql).all(), before);
  } finally {
    db.close();
  }
  assert.throws(() => openDb(file, MIGRATIONS.slice(0, 42)), /対応していない版のため開けません/);
});
