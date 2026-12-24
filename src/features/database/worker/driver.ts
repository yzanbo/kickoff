// ワーカーの中で使う接続の API（種類ごとの流し方と読み方から common.ts の driverOf が組む）。テーブルなどの場所 path は種類ごとに読み替える
import type { DbDatabases, DbDefinition, DbObject, DbObjectPath, DbQueryResult, DbRowFilter, DbSort, DbTableDetail } from "@shared/database/types";
import type { DbEditParam } from "@shared/database/dbEdit";
import type { DbOutlineTable } from "@shared/database/types";
import type { DbValueDetail } from "@shared/database/workerProtocol";

/** 結果の列 */
export type DbColumns = DbQueryResult["columns"];

export interface DbDriver {
  /** まだつながっているか（DB が接続を切ったら false。次の頼みでつなぎ直す） */
  alive(): boolean;
  serverVersion(): Promise<string | null>;
  databases(): Promise<DbDatabases>;
  schemas(database: string | null): Promise<string[]>;
  objects(path: DbObjectPath): Promise<DbObject[]>;
  table(path: DbObjectPath, name: string): Promise<DbTableDetail>;
  /** 関数・列挙型の定義（ない種類は失敗にする） */
  definition(path: DbObjectPath, kind: "function" | "enum", name: string): Promise<DbDefinition>;
  /** テーブルの行（filter の値は params で渡す。@shared/database/dbFilter の filterSql。detail を省けば head） */
  rows(path: DbObjectPath, name: string, sort: DbSort[], offset: number, limit: number, filter: DbRowFilter, detail?: DbValueDetail): Promise<DbQueryResult>;
  count(path: DbObjectPath, name: string, filter: DbRowFilter): Promise<number>;
  outline(path: DbObjectPath): Promise<DbOutlineTable[]>;
  /** 1 つの文を流し、頭の skip 行を飛ばして max_rows 行まで読む（skip は SQL のタブの「さらに読む」。読み取りの文だけ） */
  query(sql: string, maxRows: number, skip?: number): Promise<DbQueryResult>;
  /**
   * 1 つの文を流し、すべての行を読んだままの値で 1 行ずつ渡す（AI の結果を CSV に書き出す。行の数の上限なし。
   * 列は行より先に渡す）。行を返さない文は当たった行の数
   */
  stream(sql: string, onColumns: (columns: DbColumns) => void, onRow: (row: unknown[]) => void): Promise<{ affected: number | null }>;
  /** 値を params で渡して 1 つの文を流し、当たった行の数を返す（セルの編集。BEGIN・COMMIT もこれで流す） */
  execute(sql: string, params: DbEditParam[]): Promise<number>;
  /** 流している文を止める（止められない種類は何もしない） */
  cancel(): Promise<void>;
  inTransaction(): boolean;
  /** 文の失敗のあとに、inTransaction を DB の様子にそろえる（失敗の答えで様子が分かる種類は何もしない） */
  syncTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
}
