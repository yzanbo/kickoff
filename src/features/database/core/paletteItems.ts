// AI の画面を開くツール（palette の open_tool_view）に渡す、「DB」の画面の接続とテーブル（AI に見せる接続だけ。見せない接続は名前を出さずに断る）。
// 接続とテーブルは AI の db_connections・db_objects で探せるので、探すツールには出さない。テーブルはつないで確かめる（つなぐ作業場所はチャットの作業場所）
import type { PaletteAiItems, PaletteChatPlace } from "@/features/palette/core/index";
import { defaultObjectPath } from "@shared/database/defaultPath";
import { DATABASE_VIEW_NAME } from "@shared/database/viewNames";
import type { DbConnection, DbDatabases, DbObject, DbObjectPath } from "@shared/database/types";
import type { Project } from "@shared/projects/types";
import { Invalid } from "@/foundation/core/errors";
import { askUserIfLocked } from "./aiTools";
import type { DbScope } from "./scope";
import type { DatabaseService } from "./service";

/** AI の渡した値を、接続の名前とその中のテーブルに分ける（接続の名前に「/」があってもよいよう、長い名前から合わせる。テーブルがなければ null） */
export function splitDbItem(connections: readonly Pick<DbConnection, "name">[], given: string): { connection: string; table: string | null } {
  const exact = connections.find((c) => c.name === given) ?? connections.find((c) => c.name.toLowerCase() === given.toLowerCase());
  if (exact) return { connection: exact.name, table: null };
  const prefixed = [...connections].sort((a, b) => b.name.length - a.name.length).find((c) => given.startsWith(`${c.name}/`) && given.length > c.name.length + 1);
  if (prefixed) return { connection: prefixed.name, table: given.slice(prefixed.name.length + 1) };
  const at = given.indexOf("/");
  return at > 0 ? { connection: given.slice(0, at), table: given.slice(at + 1) || null } : { connection: given, table: null };
}

/** テーブルの指定（PostgreSQL は「スキーマ.テーブル」も。スキーマを省けば既定の場所 base のスキーマ = public。スキーマのない DB は base.schema が null） */
const tableIn = (given: string, base: DbObjectPath): { schema: string | null; name: string } => {
  const at = given.indexOf(".");
  if (base.schema === null) return { schema: null, name: given };
  return at > 0 ? { schema: given.slice(0, at), name: given.slice(at + 1) } : { schema: base.schema, name: given };
};

/** palette に登録するもの */
export function dbAiItems(d: {
  databases: Pick<DatabaseService, "aiConnections" | "findAiConnection"> & { databases(scope: DbScope): Promise<DbDatabases>; objects(scope: DbScope, path: DbObjectPath): Promise<readonly DbObject[]> };
  project(id: number): Project | undefined;
}): PaletteAiItems {
  const projectOf = (place: PaletteChatPlace) => {
    const project = d.project(place.projectId);
    if (!project) throw new Error("このチャットのプロジェクトが見つかりません");
    return project;
  };
  return {
    view: DATABASE_VIEW_NAME.id,
    help: "AI に見せる接続の名前（db_connections の名前。その接続を開く）か「接続の名前/テーブル」（PostgreSQL は「接続の名前/スキーマ.テーブル」も。そのテーブルのタブを開く）",
    async resolve(place, item) {
      const project = projectOf(place);
      const { connection, table } = splitDbItem(d.databases.aiConnections(project.id), item);
      // 見せない接続は名前を出さずに断る（DB のツール・open_sql と同じ断り）
      const c = d.databases.findAiConnection(project.id, connection, { connecting: table !== null });
      if (table === null) return { item: { kind: "db_connection", connection_id: c.id }, label: `DB の接続「${c.name}」` };
      return askUserIfLocked(async () => {
        const scope = { connection: c, project, workdir: place.worktree };
        // DB は ⌘K の「DB のテーブル」・ER 図と同じ既定の場所（いまつないでいる DB）
        const base = defaultObjectPath(await d.databases.databases(scope));
        const { database } = base;
        const { schema, name } = tableIn(table, base);
        const found = (await d.databases.objects(scope, { database, schema })).find((o) => o.name === name && (o.kind === "table" || o.kind === "view"));
        if (!found || (found.kind !== "table" && found.kind !== "view")) throw new Invalid(`接続「${c.name}」に「${table}」というテーブル・ビューはありません（db_objects で一覧）`);
        return { item: { kind: "db_table", connection_id: c.id, database, schema, name: found.name, object: found.kind }, label: `${found.kind === "view" ? "ビュー" : "テーブル"}「${found.name}」` };
      });
    },
  };
}
