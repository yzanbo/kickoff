// 接続の既定の場所（純粋）。木で場所を開いていないときの「DB のテーブル」の探す元・ER 図・AI の open_tool_view のテーブルが同じ場所を指す
import type { DbDatabases, DbObjectPath } from "./types";

/** 既定の場所（DB はいまつないでいるもの、なければ一覧の初め。スキーマは PostgreSQL なら public、ほかは null） */
export const defaultObjectPath = (dbs: DbDatabases): DbObjectPath => ({ database: dbs.current ?? dbs.databases[0] ?? null, schema: dbs.has_schemas ? "public" : null });
