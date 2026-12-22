import type { DatabaseSync } from "node:sqlite";
import type { ProviderId } from "@shared/settings/types";

/** 消すのを待っている AI の会話（表 session_disposals） */
export interface SessionDisposal {
  provider: ProviderId;
  session_id: string;
  /** サブエージェントの会話なら、消した親の会話（一時の会話は null） */
  parent_id: string | null;
}

export type SessionDisposalStore = ReturnType<typeof createSessionDisposalStore>;

/** 消すのを待っている会話の店（一時の会話と、消した会話のサブエージェントの残り物）。利用者の会話ではないので、画面にもゴミ箱にも出さない */
export function createSessionDisposalStore(db: DatabaseSync) {
  const insert = (provider: ProviderId, sessionId: string, parentId: string | null, at: string) =>
    db.prepare("INSERT OR IGNORE INTO session_disposals (provider, session_id, parent_id, leftover_only, created_at) VALUES (?, ?, ?, ?, ?)").run(provider, sessionId, parentId, parentId === null ? 0 : 1, at);
  const list = (where: string, ...values: string[]) => db.prepare(`SELECT provider, session_id, parent_id FROM session_disposals WHERE ${where}`).all(...values) as unknown as SessionDisposal[];
  return {
    /** 一時の会話を控える（会話ごと消す） */
    addTemporary(provider: ProviderId, sessionId: string, at: string): void {
      insert(provider, sessionId, null, at);
    },
    /** 親の会話を消すと ID を読めなくなる、下の会話の残り物を控える */
    addLeftovers(provider: ProviderId, parentId: string, sessionIds: readonly string[], at: string): void {
      for (const id of sessionIds) insert(provider, id, parentId, at);
    },
    leftoversOf: (provider: ProviderId, parentId: string): SessionDisposal[] => list("provider = ? AND parent_id = ?", provider, parentId),
    /** before より前に控えたもの（まだ試していないもの・試した時刻の古いものから） */
    waiting: (before: string): SessionDisposal[] => list("created_at < ? ORDER BY tried_at, created_at, session_id", before),
    /** before より前に控え、試しても残っているものの数（AI ごと） */
    stuck: (before: string) =>
      (db.prepare("SELECT provider, count(*) AS count FROM session_disposals WHERE created_at < ? AND tried_at IS NOT NULL GROUP BY provider ORDER BY provider").all(before) as { provider: ProviderId; count: number }[]).map((r) => ({ ...r })),
    tried(provider: ProviderId, sessionId: string, at: string): void {
      db.prepare("UPDATE session_disposals SET tried_at = ? WHERE provider = ? AND session_id = ?").run(at, provider, sessionId);
    },
    forget(provider: ProviderId, sessionId: string): void {
      db.prepare("DELETE FROM session_disposals WHERE provider = ? AND session_id = ?").run(provider, sessionId);
    },
    forgetLeftoversOf(provider: ProviderId, parentId: string): void {
      db.prepare("DELETE FROM session_disposals WHERE provider = ? AND parent_id = ?").run(provider, parentId);
    },
  };
}
