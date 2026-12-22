import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v38: 記録が指すセッションと添付を探す部分索引を足し、いまある記録は変えずに索引へ入れる", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v37 = openDb(file, MIGRATIONS.slice(0, 37));
  const project = Number(v37.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const chat = Number(v37.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'completed') RETURNING id").get(project)!.id);
  const add = v37.prepare("INSERT INTO chat_events (chat_id, type, data) VALUES (?, ?, ?)");
  add.run(chat, "init", JSON.stringify({ session_id: "s1" }));
  add.run(chat, "user", JSON.stringify({ text: "はじめ" }));
  add.run(chat, "tool_result", JSON.stringify({ content: "大きい結果" }));
  const eventsSql = "SELECT id, type, data, created_at FROM chat_events ORDER BY id";
  const before = v37.prepare(eventsSql).all();
  v37.close();

  const db = openDb(file, MIGRATIONS.slice(0, 38));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 38);
    assert.deepEqual(db.prepare(eventsSql).all(), before);
    const session = db.prepare("SELECT json_extract(data, '$.session_id') AS sid FROM chat_events INDEXED BY idx_chat_events_session WHERE type IN ('init', 'result', 'workplace_moved')").all();
    assert.deepEqual(session.map((r) => r.sid), ["s1"]);
    const upload = db
      .prepare("SELECT type FROM chat_events INDEXED BY idx_chat_events_upload WHERE type IN ('user', 'approval_resolved', 'provider_switched', 'workplace_moved', 'transcript_handoff')")
      .all();
    assert.deepEqual(upload.map((r) => r.type), ["user"]);
  } finally {
    db.close();
  }
});
