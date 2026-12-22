import type { DatabaseSync } from "node:sqlite";
import type { ProviderId } from "@shared/settings/types";

/** 会話の写し元（表 session_sources。さかのぼった先まで 1 行ずつ） */
export interface SessionSource {
  source_id: string;
  source_provider: ProviderId;
  source_cwd: string;
}

/** 写した会話と、その写し元の店。使っているかの判定は sessions/sessionUse.ts。知らせは出さない（画面には出さないため） */
export function createSessionSourceStore(db: DatabaseSync) {
  const sourcesOf = (sessionId: string): SessionSource[] =>
    (db.prepare("SELECT source_id, source_provider, source_cwd FROM session_sources WHERE session_id = ? ORDER BY source_id").all(sessionId) as unknown as SessionSource[]).map((r) => ({ ...r }));
  return {
    sourcesOf,
    /** 写した会話の写し元を書く。写し元自身の写し元も一緒に書くので、読む側は 1 回引けば祖先まで分かる */
    add(sessionId: string, source: SessionSource): void {
      const insert = db.prepare("INSERT OR IGNORE INTO session_sources (session_id, source_id, source_provider, source_cwd) VALUES (?, ?, ?, ?)");
      for (const s of [source, ...sourcesOf(source.source_id)]) if (s.source_id !== sessionId) insert.run(sessionId, s.source_id, s.source_provider, s.source_cwd);
    },
    /** 会話が中身ごと新しい ID に移ったとき、古い ID の写し元を新しい ID に引き継ぐ（古い ID の行は、その会話が消えるまで残す） */
    inherit(fromId: string, toId: string): void {
      db.prepare(
        `INSERT OR IGNORE INTO session_sources (session_id, source_id, source_provider, source_cwd)
         SELECT ?, source_id, source_provider, source_cwd FROM session_sources WHERE session_id = ? AND source_id <> ?`,
      ).run(toId, fromId, toId);
    },
    /** その会話の写し元の行を消す（会話が本当に消えたとき） */
    forget(sessionId: string): void {
      db.prepare("DELETE FROM session_sources WHERE session_id = ?").run(sessionId);
    },
  };
}
