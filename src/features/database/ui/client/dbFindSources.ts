// テーブルを名前で探す元を読む（「テーブル・列を探す」（⌘⇧O）と、⌘K の「DB のテーブル」で同じ場所を読む）
import type { DbConnection, DbObjectPath } from "@shared/database/types";
import { uniqueBy } from "@shared/foundation/record";
import { dbApi, dbAt } from "@/features/database/ui/api";
import { objectPathLabel } from "@/features/database/ui/dbFormat";
import { openTreePaths, type DbFindSource } from "./dbFind";

/** 一度に読む場所の数の上限（開いている木の階層が多くても、読みに行くのはここまで） */
const MAX_PLACES = 10;

export interface DbFindTargets {
  projectId: number;
  /** 読む接続（つないでいない接続を渡すと、読むためにつなぐ。渡す側が選ぶ） */
  connections: readonly DbConnection[];
  /** 置き場所の木で開いている行のキー（読む場所。接続の木で場所を開いていなければ既定の DB・スキーマ） */
  treeOpen: readonly string[];
  /** ほかより先に読む場所（開いているテーブル・ER 図のタブの場所） */
  first?: { connectionId: number; path: DbObjectPath } | null;
  worktreeOf: (connectionId: number) => string | null;
  /** 列の名前も読む（⌘K はテーブルの名前だけで探すので読まない） */
  columns: boolean;
}

/** 接続ごとの場所のテーブル・ビュー（と列の名前）を読む。読めなかった場所の数も返す */
export async function loadDbFindSources({ projectId, connections, treeOpen, first, worktreeOf, columns }: DbFindTargets): Promise<{ sources: DbFindSource[]; failed: number }> {
  // 接続ごとの場所（既定の DB を聞く接続は並べて待つ。並びは接続の順のまま）
  const found = await Promise.all(
    connections.map(async (c): Promise<{ c: DbConnection; paths: DbObjectPath[] } | null> => {
      const paths = openTreePaths(treeOpen, c.id, c.engine);
      if (first && first.connectionId === c.id) paths.unshift(first.path);
      if (paths.length > 0) return { c, paths };
      // 木で場所を開いていなければ既定の DB（PostgreSQL は public のスキーマ）
      const dbs = await dbApi("GET /api/projects/:projectId/db-connections/:connectionId/databases", dbAt(projectId, c.id, worktreeOf(c.id))).catch(() => null);
      return dbs ? { c, paths: [{ database: dbs.current ?? dbs.databases[0] ?? null, schema: dbs.has_schemas ? "public" : null }] } : null;
    }),
  );
  let failed = found.filter((f) => f === null).length;
  const places = found.flatMap((f) => (f ? uniqueBy(f.paths, (p) => objectPathLabel(p)).map((path) => ({ c: f.c, path })) : []));
  const sources = await Promise.all(
    places.slice(0, MAX_PLACES).map(async ({ c, path }): Promise<DbFindSource | null> => {
      const at = dbAt(projectId, c.id, worktreeOf(c.id));
      try {
        const [objects, outline] = await Promise.all([
          dbApi("POST /api/projects/:projectId/db-connections/:connectionId/objects", { ...at, body: { path } }),
          columns ? dbApi("POST /api/projects/:projectId/db-connections/:connectionId/outline", { ...at, body: { path } }) : null,
        ]);
        return { connection_id: c.id, path, objects, columns: new Map((outline ?? []).map((t) => [t.name, t.columns])) };
      } catch {
        failed += 1;
        return null;
      }
    }),
  );
  return { sources: sources.filter((s): s is DbFindSource => s !== null), failed };
}
