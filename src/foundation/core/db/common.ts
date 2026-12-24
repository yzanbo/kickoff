import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { NOW } from "./db";
import type { BusEvent } from "@shared/foundation/contract";

// db/ の各表の店で共通に使う小さな部品（店をまとめるのは store.ts）

/** SQL に渡す行（列名 → 値） */
export type Row = Record<string, SQLInputValue>;

/** 変更の知らせ（SSE で画面に配る） */
export type Notify = (e: BusEvent) => void;

/** 保存したあとの知らせ（知らせ先の失敗で、保存済みの操作を失敗扱いにしない。失敗にすると、呼ぶ側が済んだことを元へ戻したり、やり直して二重に行ったりする） */
export function notifySafely(label: string, fn: () => void): void {
  try {
    fn();
  } catch (error) {
    console.warn(`[${label}] 保存後の通知に失敗しました`, error);
  }
}

/** 真偽値を DB の 0 / 1 にする（変える項目の undefined は「変えない」のまま） */
export function bit(value: boolean): 0 | 1;
export function bit(value: boolean | undefined): 0 | 1 | undefined;
export function bit(value: boolean | undefined) {
  return value === undefined ? undefined : value ? 1 : 0;
}

/**
 * patch のうち columns の列だけを UPDATE する（undefined の項目は変えない）。touch なら最後に動いた時刻（active_at。一覧の並び順）も進める。
 * 変える列がなければ何もしない
 */
export function updateRow(db: DatabaseSync, table: string, id: number, patch: Row, columns: readonly string[], touch = false) {
  const keys = Object.keys(patch).filter((k) => columns.includes(k) && patch[k] !== undefined);
  if (keys.length === 0 && !touch) return;
  const sets = [...keys.map((k) => `${k} = $${k}`), ...(touch ? [`active_at = ${NOW}`] : [])].join(", ");
  const params: Row = { id };
  for (const k of keys) params[k] = patch[k];
  db.prepare(`UPDATE ${table} SET ${sets} WHERE id = $id`).run(params);
}

/**
 * 列 column がパス path か、フォルダ path の中か（SQL の条件と値。ノートやフォルダを動かした・ゴミ箱に入れたとき、中のものも扱う）。
 * 長さは SQLite の length で数える（substr は文字の数で数えるので、UTF-16 の数の JS の length を渡すと絵文字の入ったパスでずれる）
 */
export function pathOrInside(column: string, path: string): { sql: string; values: [string, string, string] } {
  return { sql: `(${column} = ? OR substr(${column}, 1, length(?) + 1) = ? || '/')`, values: [path, path, path] };
}
