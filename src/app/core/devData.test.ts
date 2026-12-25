// 開発版の写し（seedDevData）に渡す機能の分の決まり（@/app/shared/devData）が、本物の表と設定に当たるか
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { DB_FILE, openDb } from "@/foundation/core/db/db";
import { seedDevData } from "@/foundation/core/db/devData";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { DEV_DATA_SEED_RULES } from "@/app/shared/devData";
import { MIGRATIONS } from "./migrations";

test("開発版の写し: 会議の録音のフォルダを写さず、録音の表を空にし、ほかのアプリの上でも効くキーを既定に戻す（ほかの設定は写す）。フォルダの引っ越しの記録と印も写さない", () => {
  const root = tempDir();
  const prod = path.join(root, "Kickoff");
  fs.mkdirSync(path.join(prod, "meetingRecordings"), { recursive: true });
  fs.writeFileSync(path.join(prod, "meetingRecordings", "socket"), "");
  const db = openDb(path.join(prod, DB_FILE), MIGRATIONS);
  const id = Number(
    db
      .prepare("INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source) VALUES (NULL, 'common', '会議.md', 'recording', 'local', 'ja', 'base', '{}')")
      .run().lastInsertRowid,
  );
  db.prepare("INSERT INTO meeting_recording_note_ops (recording_id, op, fingerprint) VALUES (?, '{}', 'f')").run(id);
  db.prepare("INSERT INTO settings (key, value) VALUES ('meeting_recording_hotkey', '\"Alt+Cmd+R\"'), ('meeting_recording_language', '\"en\"')").run();
  db.prepare("INSERT INTO meta (key, value) VALUES ('folder_move:1', '{}')").run();
  db.close();
  fs.mkdirSync(path.join(prod, "folder-move"));
  fs.writeFileSync(path.join(prod, "folder-move", "record.json"), "{}");

  const dev = path.join(root, "Kickoff Dev");
  assert.equal(seedDevData(prod, dev, DEV_DATA_SEED_RULES), true);
  assert.ok(!fs.existsSync(path.join(dev, "meetingRecordings")));
  assert.ok(!fs.existsSync(path.join(dev, "folder-move")));
  const copy = new DatabaseSync(path.join(dev, DB_FILE));
  try {
    assert.deepEqual(copy.prepare("SELECT id FROM meeting_recordings").all(), []);
    assert.deepEqual(copy.prepare("SELECT id FROM meeting_recording_note_ops").all(), []);
    assert.deepEqual(copy.prepare("SELECT key FROM meta WHERE key LIKE 'folder_move%'").all(), []);
    const keys = copy.prepare("SELECT key FROM settings WHERE key LIKE 'meeting_recording_%'").all().map((r) => r.key);
    assert.deepEqual(keys, ["meeting_recording_language"]);
  } finally {
    copy.close();
  }
});
