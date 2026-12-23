import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v43: 会議の録音に、済んだ知らせを見終えたかを足す。前からある録音は見終えたことにし、新しい録音は見ていない。0 と 1 のほかは入らない", () => {
  const file = path.join(tempDir(), DB_FILE);
  const insert = "INSERT INTO meeting_recordings (place, note_path, state, method, language, model, source) VALUES ('common', ?, 'done', 'macos', 'ja', 'm', '{}')";
  const v42 = openDb(file, MIGRATIONS.slice(0, 42));
  v42.prepare(insert).run("前.md");
  v42.close();

  const db = openDb(file, MIGRATIONS.slice(0, 43));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 43);
    db.prepare(insert).run("新.md");
    const rows = db.prepare("SELECT note_path, result_seen FROM meeting_recordings ORDER BY id").all() as { note_path: string; result_seen: number }[];
    assert.deepEqual(rows.map((r) => [r.note_path, r.result_seen]), [["前.md", 1], ["新.md", 0]]);
    assert.throws(() => db.prepare("UPDATE meeting_recordings SET result_seen = 2").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});
