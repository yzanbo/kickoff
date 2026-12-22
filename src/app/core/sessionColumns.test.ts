import assert from "node:assert/strict";
import { test } from "vitest";
import { openDb } from "@/foundation/core/db/db";
import { MEMORY_DB } from "@/foundation/core/testing/memoryDb";
import { DEV_DATA_SEED_RULES } from "@/app/shared/devData";
import { MIGRATIONS } from "./migrations";

/**
 * AI の会話の ID を持つ列と、会話を使っているかの判定（chat の sessions/sessionUse.ts）での扱い。
 * 列を増やしたら、判定で数えるか、数えない理由をここに書く（数え漏らすと、使っている会話を片付けてしまう）
 */
const SESSION_COLUMNS: Record<string, string> = {
  "agent_sessions.session_id": "数えない: Kickoff が作った会話の覚えで、片付ける候補の側",
  "chat_provider_sessions.session_id": "数える: 離れた AI の会話（remembered）",
  "chats.session_id": "数える: チャットのいまの会話",
  "restored_sessions.session_id": "数える: ゴミ箱から戻した会話",
  "session_disposals.session_id": "数えない: Kickoff が裏で開いた一時の会話と、消した会話の残り物で、消す側",
  "session_sources.session_id": "数えない: 写した会話。使っているかは、その会話の持ち主で決まる",
  "session_sources.source_id": "数える: 使っている会話の写し元",
};

test("AI の会話の ID を持つ列は、どれも判定での扱いを決めてある", () => {
  const db = openDb(MEMORY_DB, MIGRATIONS);
  try {
    const rows = db
      .prepare(
        `SELECT m.name || '.' || c.name AS col FROM sqlite_master m JOIN pragma_table_info(m.name) c
         WHERE m.type = 'table' AND (c.name LIKE '%session_id' OR c.name LIKE '%source_id') ORDER BY col`,
      )
      .all() as { col: string }[];
    assert.deepEqual(rows.map((r) => r.col), Object.keys(SESSION_COLUMNS).sort());
  } finally {
    db.close();
  }
});

/** 開発版へ写す DB に残す表（ほかは空にする。残すと、開発版が製品版の会話を自分のものとして片付ける） */
const COPIED_TO_DEV = ["chat_provider_sessions", "chats", "session_sources"];

test("AI の会話の ID を持つ表は、開発版へ写すか空にするかを決めてあり、AI の置き場にある会話を待つゴミ箱の行は写さない", () => {
  const tables = [...new Set(Object.keys(SESSION_COLUMNS).map((column) => column.split(".")[0]))];
  // agent_sessions は土台（seedDevData）がいつも空にする
  const emptied = ["agent_sessions", ...DEV_DATA_SEED_RULES.emptyTables.filter((name) => tables.includes(name))];
  assert.deepEqual([...COPIED_TO_DEV, ...emptied].sort(), tables.sort());
  const db = openDb(MEMORY_DB, MIGRATIONS);
  try {
    const add = db.prepare("INSERT INTO trash_items (id, kind, label, details, trashed_at) VALUES (?, 'session', '会話記録', ?, '2026-12-01T00:00:00.000Z')");
    add.run("in-place", JSON.stringify({ session_id: "a", in_place: true }));
    add.run("moved", JSON.stringify({ session_id: "b" }));
    for (const { table, where } of DEV_DATA_SEED_RULES.deleteRows) db.exec(`DELETE FROM ${table} WHERE ${where}`);
    assert.deepEqual(db.prepare("SELECT id FROM trash_items").all().map((r) => r.id), ["moved"]);
  } finally {
    db.close();
  }
});
