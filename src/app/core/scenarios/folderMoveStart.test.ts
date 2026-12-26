// 前の名前のフォルダの引っ越しが、起動の途中（機能を組み立てる前）で済み、チャットが新しい場所のノートにつながったまま始まるか（本物の起動の入口を、偽の外の世界で通す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, openDb } from "@/foundation/core/db/db";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "@/app/core/migrations";
import { startCore } from "@/app/core/startCore";
import { testStore } from "@/app/core/testing/testStore";
import { testEnv, testFakes, testPlatform } from "@/app/core/testing/testEnv";

test("起動すると、前の名前のフォルダが新しい名前になり、送信待ちとチャットのノートも新しい場所を指す", async () => {
  const dataDir = tempDir();
  const fakes = testFakes(dataDir);
  const start = async () => {
    const core = await startCore({ dataDir, port: 0, platform: testPlatform(fakes), platformParts: testEnv(fakes).platformParts }, () => testEnv(fakes));
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= core.close());
    afterTest(close);
    return close;
  };
  await (await start())();
  const file = path.join(dataDir, DB_FILE);
  const repo = tempDir();
  const notes = path.join(fakes.noteFake.defaultDir, "p");
  fs.mkdirSync(path.join(notes, "タスク/0001_a"), { recursive: true });
  fs.writeFileSync(path.join(notes, "タスク/0001_a/設計.md"), "設計");
  const store = testStore({ file });
  const { db } = store;
  const project = store.projects.create({ name: "p", repo_path: repo, provider: "claude" }).id;
  store.projects.update(project, { note_folder: "p" });
  const chat = Number(db.prepare("INSERT INTO chats (project_id, title, provider, permission_mode, status, note_path) VALUES (?, 'c', 'claude', 'default', 'idle', 'タスク/0001_a/設計.md')").run(project).lastInsertRowid);
  const later = [{ id: "q", text: "頼む", options: {}, attachments: [{ id: "1", kind: "note", name: "設計", note: "タスク/0001_a/設計.md" }], created_at: "2026-01-01T00:00:00.000Z" }];
  db.prepare("INSERT INTO chat_outbox (chat_id, later) VALUES (?, ?)").run(chat, JSON.stringify(later));
  store.close();

  await (await start())();
  assert.equal(fs.readFileSync(path.join(notes, "_tasks/0001_a/_design/design.md"), "utf8"), "設計");
  assert.equal(fs.existsSync(path.join(notes, "タスク")), false);
  const after = openDb(file, MIGRATIONS);
  try {
    assert.equal(after.prepare("SELECT note_path FROM chats WHERE id = ?").get(chat)?.note_path, "_tasks/0001_a/_design/design.md");
    // 終わるときに chat が送信待ちを書き戻しても、前のパスに戻らない
    assert.match(String(after.prepare("SELECT later FROM chat_outbox WHERE chat_id = ?").get(chat)?.later), /_tasks\/0001_a\/_design\/design\.md/);
  } finally {
    after.close();
  }
});
