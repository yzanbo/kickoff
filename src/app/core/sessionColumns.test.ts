import assert from "node:assert/strict";
import { test } from "vitest";
import { openDb } from "@/foundation/core/db/db";
import { MEMORY_DB } from "@/foundation/core/testing/memoryDb";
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
