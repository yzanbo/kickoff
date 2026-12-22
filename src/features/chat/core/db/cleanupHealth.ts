import type { DatabaseSync } from "node:sqlite";

/** 続けて調べられない相手（表 session_cleanup_health の scope。sibling = もう片方の Kickoff の DB） */
type CleanupScope = "sibling";

/** 続けてできていない理由と、続けて失敗し始めた時刻 */
interface CleanupTrouble {
  reason: string;
  since: string;
}

/** AI の会話の片付けが続けてできていない覚え。「1 日続けて」を、Kickoff を毎日終える人でも数えられるように DB に置く */
export function createCleanupHealthStore(db: DatabaseSync) {
  return {
    /** できなかった（始まりの時刻は、続いている間は変えない） */
    failed(scope: CleanupScope, reason: string, at: string): void {
      db.prepare("INSERT INTO session_cleanup_health (scope, reason, since) VALUES (?, ?, ?) ON CONFLICT (scope) DO UPDATE SET reason = excluded.reason").run(scope, reason, at);
    },
    /** できた（続けて失敗していた覚えを消す） */
    recovered(scope: CleanupScope): void {
      db.prepare("DELETE FROM session_cleanup_health WHERE scope = ?").run(scope);
    },
    get(scope: CleanupScope): CleanupTrouble | null {
      const row = db.prepare("SELECT reason, since FROM session_cleanup_health WHERE scope = ?").get(scope) as CleanupTrouble | undefined;
      return row ? { ...row } : null;
    },
  };
}
