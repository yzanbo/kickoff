import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v37: チャットに自動圧縮の上限と実測の列を足し（いまのチャットは既定・実測なし）、割合の設定だけを消す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v36 = openDb(file, MIGRATIONS.slice(0, 36));
  const project = Number(v36.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v36.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'completed')").run(project);
  v36.prepare("INSERT INTO settings (key, value) VALUES ('auto_compact_pct', '50'), ('default_provider', '\"codex\"')").run();
  v36.close();

  const db = openDb(file, MIGRATIONS.slice(0, 37));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 37);
    const row = () => ({ ...db.prepare("SELECT auto_compact_tokens, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled FROM chats").get() });
    assert.deepEqual(row(), { auto_compact_tokens: null, context_auto_compact_window: null, context_auto_compact_threshold: null, context_auto_compact_enabled: null });
    assert.deepEqual(
      db
        .prepare("SELECT key FROM settings ORDER BY key")
        .all()
        .map((r) => r.key),
      ["default_provider"],
    );
    // 下限は入口の検証が守る（DB は正の数だけを確かめる）
    db.prepare("UPDATE chats SET auto_compact_tokens = 50000").run();
    assert.throws(() => db.prepare("UPDATE chats SET auto_compact_tokens = 0").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("UPDATE chats SET context_auto_compact_enabled = 2").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});
