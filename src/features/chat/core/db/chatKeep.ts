// 消えるまでの日を数え始める時刻 kept_from（「あと 30 日残す」・戻した・固定を外した）。店の中だけの列で、読むのは chatExpiry。
// chats の表の店（chats.ts）の中で使う
import type { DatabaseSync } from "node:sqlite";

export function createChatKeep(db: DatabaseSync) {
  return {
    /** kept_from のあるチャット（ゴミ箱のものは除く。ID → 時刻） */
    keptFrom(): Map<number, string> {
      const rows = db.prepare("SELECT id, kept_from FROM chats WHERE kept_from IS NOT NULL AND trashed_at IS NULL").all() as { id: number; kept_from: string }[];
      return new Map(rows.map((r) => [r.id, r.kept_from]));
    },
    /** そのチャットを at から数え直す（最後に動いた時刻は進めない: 並び順を変えない） */
    keep(ids: readonly number[], at: string): void {
      const stmt = db.prepare("UPDATE chats SET kept_from = ? WHERE id = ? AND trashed_at IS NULL");
      for (const id of ids) stmt.run(at, id);
    },
  };
}
