// DB が壊れているかの見分けと、中身を失わずに作り直せる索引の直し方（控えを取るたびに調べる）
import type { DatabaseSync } from "node:sqlite";

const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

/** 壊れている・データベースではない、の失敗か。node:sqlite は細かい番号（検索の索引の壊れは 267 など）で返すので、下の 8 ビットで比べる */
export function isDamageCode(errcode: number | null): boolean {
  if (errcode === null) return false;
  const primary = errcode & 0xff;
  return primary === SQLITE_CORRUPT || primary === SQLITE_NOTADB;
}

/** node:sqlite の失敗の番号（SQLite の失敗でなければ null） */
export const errcodeOf = (e: unknown): number | null => (e instanceof Error && "errcode" in e && typeof e.errcode === "number" ? e.errcode : null);

/** quick_check の答えの読み。repair = 元の表から作り直せば直る索引だけが壊れている */
export type CheckVerdict = { kind: "ok" } | { kind: "repair"; searches: string[]; indexes: string[] } | { kind: "damaged" };

/** 索引と表の行の数が合わないだけのときの行（索引の名前） */
const INDEX_LINE = /^(?:wrong # of entries in index|row \d+ missing from index) (\S+)$/;

/** searches = その DB にある全文検索（FTS5）の表。検索の索引の行は SQLite の版で文が違うので、「fts5」と表の名前があるかで見る */
export function judgeCheck(lines: readonly string[], searches: readonly string[]): CheckVerdict {
  if (lines.length === 1 && lines[0] === "ok") return { kind: "ok" };
  const found = { searches: new Set<string>(), indexes: new Set<string>() };
  for (const line of lines) {
    const index = INDEX_LINE.exec(line)?.[1];
    const search = /fts5/i.test(line) ? searches.find((name) => new RegExp(`\\b${name}\\b`).test(line)) : undefined;
    if (index) found.indexes.add(index);
    else if (search) found.searches.add(search);
    else return { kind: "damaged" };
  }
  if (found.searches.size + found.indexes.size === 0) return { kind: "damaged" };
  return { kind: "repair", searches: [...found.searches], indexes: [...found.indexes] };
}

/** 全文検索（FTS5）の表の名前 */
export const searchTables = (db: DatabaseSync): string[] =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE VIRTUAL TABLE%USING fts5%'").all() as { name: string }[]).map((r) => r.name);

/** SQL の中の名前の引用 */
export const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** 索引を元の表から作り直す（DB を書いている接続で流す。別の接続から書くと、コアの書き込みが断られるため） */
export function rebuildIndexes(db: DatabaseSync, { searches, indexes }: { searches: readonly string[]; indexes: readonly string[] }): void {
  for (const name of searches) db.exec(`INSERT INTO ${quoted(name)}(${quoted(name)}) VALUES ('rebuild')`);
  for (const name of indexes) db.exec(`REINDEX ${quoted(name)}`);
}
