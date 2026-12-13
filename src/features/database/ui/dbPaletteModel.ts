// ⌘K の「DB のテーブル」「DB の接続」の計算（最近開いたものの ID の組み立てと読み戻し・「DB」の画面で開く頼み・探す元から開けるテーブルの並び・
// AI のツールが SQL を開いた接続の形）。React に依らない
import type { OpenViewRequest } from "@shared/chat/openView";
import { DB_OBJECT_KINDS, type DbObjectKind, type DbObjectPath } from "@shared/database/types";
import type { RecentRef } from "@/features/palette/ui";
import type { ToolViewOpenRequest } from "@/features/projects/ui";
import type { DbFindSource } from "./client/dbFind";

/** ⌘K から開く DB のテーブル・ビュー 1 つ */
export interface DbTableTarget {
  connectionId: number;
  path: DbObjectPath;
  name: string;
  object: DbObjectKind;
}

/** 最近開いた接続（ID は接続の ID） */
export const dbConnectionRecentRef = (projectId: number, connectionId: number, worktree: string | null): RecentRef => ({ kind: "dbConnection", id: String(connectionId), projectId, worktree });

/** 最近開いたテーブル（ID は接続・場所・種類・名前の JSON。名前に何が入っていても読み戻せるように） */
export const dbTableRecentRef = (projectId: number, t: DbTableTarget, worktree: string | null): RecentRef => ({
  kind: "dbTable",
  id: JSON.stringify([t.connectionId, t.path.database, t.path.schema, t.object, t.name]),
  projectId,
  worktree,
});

/** 「DB」の画面でその接続を選ぶ頼み（⌘K の行と AI の open_tool_view で同じ。作業場所は本体なら null） */
export const dbConnectionRequest = (connectionId: number, worktree: string | null): ToolViewOpenRequest => ({ kind: "dbConnection", connectionId, ...(worktree ? { worktree } : {}) });

/** 「DB」の画面でそのテーブル・ビューのタブを開く頼み（⌘K の行と AI の open_tool_view で同じ。作業場所は本体なら null） */
export const dbTableRequest = (table: DbTableTarget, worktree: string | null): ToolViewOpenRequest => ({ kind: "dbTable", table, ...(worktree ? { worktree } : {}) });

/** AI の open_tool_view が指したテーブル・ビュー（コアが引いた接続・場所・名前） */
export const dbTableTargetOf = (item: { connection_id: number; database: string | null; schema: string | null; name: string; object: DbObjectKind }): DbTableTarget => ({
  connectionId: item.connection_id,
  path: { database: item.database, schema: item.schema },
  name: item.name,
  object: item.object,
});

/** AI のツールが SQL のタブを開いた接続を最近開いたものに載せる形（頼んだチャットの作業場所で。ほかの種類は null） */
export const aiOpenedSqlRecent = (request: OpenViewRequest): RecentRef | null =>
  request.kind === "sql" ? dbConnectionRecentRef(request.project_id, request.connection_id, request.lineage.at(-1)?.worktree_path ?? null) : null;

/** 最近開いた接続の ID（読めなければ null） */
export function dbConnectionIdOf(ref: RecentRef): number | null {
  const id = Number(ref.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const isNullableString = (v: unknown): v is string | null => v === null || typeof v === "string";
const isObjectKind = (v: unknown): v is DbObjectKind => (DB_OBJECT_KINDS as readonly unknown[]).includes(v);

/** 最近開いたテーブル（読めなければ null） */
export function dbTableOf(ref: RecentRef): DbTableTarget | null {
  let value: unknown;
  try {
    value = JSON.parse(ref.id);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 5) return null;
  const [connectionId, database, schema, object, name] = value as unknown[];
  if (typeof connectionId !== "number" || !isNullableString(database) || !isNullableString(schema) || !isObjectKind(object) || typeof name !== "string") return null;
  return { connectionId, path: { database, schema }, name, object };
}

/** 探す元のテーブル・ビュー（関数・列挙型は開くタブがないので除く。同じ接続・場所の同じ名前は 1 つに） */
export function dbTablesOf(sources: readonly DbFindSource[]): DbTableTarget[] {
  const out: DbTableTarget[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    for (const o of s.objects) {
      if (o.kind !== "table" && o.kind !== "view") continue;
      const key = JSON.stringify([s.connection_id, s.path.database, s.path.schema, o.name]);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ connectionId: s.connection_id, path: s.path, name: o.name, object: o.kind });
    }
  }
  return out;
}
