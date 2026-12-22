import type { DatabaseSync } from "node:sqlite";
import type { TrashDetailsByKind, TrashKind } from "@shared/trash/types";

/** 覚え書きに会話の ID を持つ種類 */
type SessionIdKind = { [K in TrashKind]: "session_id" extends keyof TrashDetailsByKind[K] ? K : never }[TrashKind];
/** 会話の ID を持つ種類を増やしたら、ここにも足す（足し忘れると型の検査で落ちる。数え漏らすと、使っている会話を消す） */
const SESSION_ID_KINDS: Record<SessionIdKind, true> = { session: true };

/**
 * ids のうち、ゴミ箱の行で待っている会話（db はほかの Kickoff のものでもよい。会話を消してよいかの判定。chat の sessions/sessionUse.ts）。
 * 会話の ID を持たない前からの行は当たらない（中身のファイルをもう置き場へ移してあるので、待っていても守るものがない）
 */
export function awaitingSessionIds(db: DatabaseSync, ids: readonly string[]): Set<string> {
  if (ids.length === 0) return new Set();
  const kinds = Object.keys(SESSION_ID_KINDS);
  const marks = (list: readonly string[]) => list.map(() => "?").join(", ");
  const rows = db
    .prepare(`SELECT json_extract(details, '$.session_id') AS sid FROM trash_items WHERE kind IN (${marks(kinds)}) AND json_extract(details, '$.session_id') IN (${marks(ids)})`)
    .all(...kinds, ...ids) as { sid: string }[];
  return new Set(rows.map((r) => r.sid));
}
