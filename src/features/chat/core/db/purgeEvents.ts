// ゴミ箱のチャットの記録を、少しずつ完全に消す。1 件のチャットの記録が何万行にもなり、1 回の DELETE（全文検索の索引を直すトリガーも流れる）では、
// その間コアが止まるため
import type { DatabaseSync } from "node:sqlite";

/** 1 回に消す記録の数と大きさ（文字の数）。どちらかに届いたらやめる */
const BATCH_LIMITS = { rows: 200, chars: 512 * 1024 };

/** そのチャットの記録を、新しい方から 1 回分だけ消す（1 回で 1 つの取引）。まだ残っていそうなら true */
export function purgeEventBatch(db: DatabaseSync, chatId: number, limits: { rows: number; chars: number } = BATCH_LIMITS): boolean {
  // 大きさは索引 idx_chat_events_meta にあるので、本文を読まずに決められる
  const rows = db.prepare("SELECT id, length(data) AS chars FROM chat_events WHERE chat_id = ? ORDER BY id DESC LIMIT ?").all(chatId, limits.rows) as { id: number; chars: number }[];
  let from: number | null = null;
  let chars = 0;
  let taken = 0;
  for (const row of rows) {
    // 1 つで上限を超える記録も、必ず 1 つは消す（進まなくなるため）
    if (taken > 0 && chars + row.chars > limits.chars) break;
    from = row.id;
    chars += row.chars;
    taken++;
  }
  if (from === null) return false;
  db.prepare("DELETE FROM chat_events WHERE chat_id = ? AND id >= ?").run(chatId, from);
  return taken < rows.length || rows.length === limits.rows;
}
