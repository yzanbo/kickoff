import type { DatabaseSync } from "node:sqlite";
import type { ProviderId } from "@shared/settings/types";

/** ゴミ箱から戻した会話（表 restored_sessions） */
export interface RestoredSession {
  session_id: string;
  provider: ProviderId;
  restored_at: string;
  /** AI の側にまだあるかを最後に確かめた時刻（まだなら null） */
  checked_at: string | null;
}

/** 「元に戻す」で戻した会話の店。どのチャットも使っていなくても、また片付けないための覚え。知らせは出さない（画面には出さないため） */
export function createRestoredSessionStore(db: DatabaseSync) {
  return {
    add(sessionId: string, provider: ProviderId, at: string): void {
      db.prepare(
        `INSERT INTO restored_sessions (session_id, provider, restored_at) VALUES (?, ?, ?)
         ON CONFLICT (session_id) DO UPDATE SET provider = excluded.provider, restored_at = excluded.restored_at, checked_at = NULL`,
      ).run(sessionId, provider, at);
    },
    /** まだ確かめていないものと、before より前に確かめたもの（確かめていないもの・確かめた時刻の古いものから limit 件） */
    toCheck(before: string, limit: number): RestoredSession[] {
      return db
        .prepare("SELECT session_id, provider, restored_at, checked_at FROM restored_sessions WHERE checked_at IS NULL OR checked_at < ? ORDER BY checked_at, session_id LIMIT ?")
        .all(before, limit) as unknown as RestoredSession[];
    },
    checked(sessionId: string, at: string): void {
      db.prepare("UPDATE restored_sessions SET checked_at = ? WHERE session_id = ?").run(at, sessionId);
    },
    forget(sessionId: string): void {
      db.prepare("DELETE FROM restored_sessions WHERE session_id = ?").run(sessionId);
    },
  };
}
