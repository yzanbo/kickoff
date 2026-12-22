// 確認なしで消える組の、7 日の数え（chat_expiry_notices。行は組のいちばん上のチャットに 1 つ）
import type { DatabaseSync } from "node:sqlite";
import type { ExpiryNotice } from "@/features/chatExpiry/core/plan";

/** DB を控えに戻したあと: 7 日の数えを消す（控えのあとに見た日・残した日が分からないので、一覧に出す所から数え直す） */
export function clearExpiryNotices(db: DatabaseSync): void {
  db.prepare("DELETE FROM chat_expiry_notices").run();
}

export function createNoticeStore(db: DatabaseSync) {
  return {
    all(): Map<number, ExpiryNotice> {
      const rows = db.prepare("SELECT chat_id, basis, seen_days, seen_on FROM chat_expiry_notices").all() as unknown as (ExpiryNotice & { chat_id: number })[];
      return new Map(rows.map(({ chat_id, ...notice }) => [chat_id, notice]));
    },
    /** 一覧に出した（数え始めた日時が変わっていれば、7 日を初めから数え直す） */
    open(chatId: number, basis: string, today: string): void {
      db.prepare(
        `INSERT INTO chat_expiry_notices (chat_id, basis, listed_on) VALUES (?, ?, ?)
         ON CONFLICT (chat_id) DO UPDATE SET basis = excluded.basis, listed_on = excluded.listed_on, seen_days = 0, seen_on = NULL`,
      ).run(chatId, basis, today);
    },
    /** 行が見えていた（同じ日は 1 日。時計が前の日へ戻った間は数えない） */
    seen(chatId: number, today: string): void {
      db.prepare("UPDATE chat_expiry_notices SET seen_days = seen_days + 1, seen_on = ? WHERE chat_id = ? AND (seen_on IS NULL OR seen_on < ?)").run(today, chatId, today);
    },
    remove(chatId: number): void {
      db.prepare("DELETE FROM chat_expiry_notices WHERE chat_id = ?").run(chatId);
    },
  };
}
