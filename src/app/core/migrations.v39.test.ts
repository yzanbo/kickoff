import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v39: 30 日で消すための列と表を足し、アーカイブ済みの固定だけを外し、自動アーカイブの設定だけを消す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v38 = openDb(file, MIGRATIONS.slice(0, 38));
  const project = Number(v38.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const chat = v38.prepare("INSERT INTO chats (project_id, provider, permission_mode, status, title, pinned, archived_at) VALUES (?, 'claude', 'default', 'completed', ?, ?, ?)");
  chat.run(project, "固定", 1, null);
  chat.run(project, "固定のままアーカイブ", 1, "2026-12-01T00:00:00.000Z");
  chat.run(project, "アーカイブ", 0, "2026-12-01T00:00:00.000Z");
  v38.prepare("INSERT INTO trash_items (id, project_id, kind, label, trashed_at) VALUES ('t', ?, 'file', 'a.md', '2026-12-01T00:00:00.000Z')").run(project);
  v38.prepare("INSERT INTO settings (key, value) VALUES ('auto_archive_days', '14'), ('default_provider', '\"codex\"')").run();
  v38.close();

  const db = openDb(file, MIGRATIONS.slice(0, 39));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 39);
    assert.deepEqual(db.prepare("SELECT title, pinned, kept_from FROM chats ORDER BY id").all().map((r) => Object.values(r)), [["固定", 1, null], ["固定のままアーカイブ", 0, null], ["アーカイブ", 0, null]]);
    assert.deepEqual(db.prepare("SELECT key FROM settings").all().map((r) => r.key), ["default_provider"]);
    assert.equal(db.prepare("SELECT purge_started_at FROM trash_items").get()!.purge_started_at, null);
    // 数えの行は、チャットが完全に消えたら一緒に消える
    db.prepare("INSERT INTO chat_expiry_notices (chat_id, basis, listed_on) VALUES (3, '2026-12-01T00:00:00.000Z', '2026-12-24')").run();
    assert.throws(() => db.prepare("UPDATE chat_expiry_notices SET seen_days = -1").run(), /CHECK constraint failed/);
    db.prepare("DELETE FROM chats WHERE id = 3").run();
    assert.equal(db.prepare("SELECT count(*) AS n FROM chat_expiry_notices").get()!.n, 0);
  } finally {
    db.close();
  }
});
