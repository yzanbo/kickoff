import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v31: チャットに一続きの作業と、作ったほうの一続きの作業を足し（いまのチャットは空）、ID と時刻はそろって空か値がある", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v30 = openDb(file, MIGRATIONS.slice(0, 30));
  const project = Number(v30.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const chat = Number(v30.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id").get(project)!.id);
  v30.close();

  const db = openDb(file, MIGRATIONS.slice(0, 31));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 31);
    const read = () => ({ ...db.prepare("SELECT work_chain_id, work_chain_at, creator_chain_id, creator_chain_at FROM chats WHERE id = ?").get(chat) });
    assert.deepEqual(read(), { work_chain_id: null, work_chain_at: null, creator_chain_id: null, creator_chain_at: null });
    for (const sql of [
      "UPDATE chats SET work_chain_id = 'c1'",
      "UPDATE chats SET work_chain_at = '2026-12-01T00:00:00.000Z'",
      "UPDATE chats SET work_chain_id = '', work_chain_at = '2026-12-01T00:00:00.000Z'",
      "UPDATE chats SET creator_chain_id = 'c0'",
      "UPDATE chats SET creator_chain_at = '2026-11-30T00:00:00.000Z'",
    ]) {
      assert.throws(() => db.prepare(sql).run(), /CHECK constraint failed/, sql);
    }
    db.prepare("UPDATE chats SET work_chain_id = 'c1', work_chain_at = '2026-12-01T00:00:00.000Z', creator_chain_id = 'c0', creator_chain_at = '2026-11-30T00:00:00.000Z'").run();
    assert.deepEqual(read(), { work_chain_id: "c1", work_chain_at: "2026-12-01T00:00:00.000Z", creator_chain_id: "c0", creator_chain_at: "2026-11-30T00:00:00.000Z" });
  } finally {
    db.close();
  }
});
