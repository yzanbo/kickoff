// ⌘K の「DB のテーブル」「DB の接続」の節: ツールバーのプロジェクトの DB の接続と、いまつないでいる接続のテーブル・ビュー（ツールパネルの DB の木で
// 開いている場所。なければ既定の DB・スキーマ。⌘K からはつなぎに行かない）と、最近開いたもの（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）。
// 登録は ./paletteSources.ts。↵ はツールバーのアイコンと同じ所のツールパネルの「DB」で、その接続を選び・そのテーブルのタブを開き、⌘↵ は「DB」の画面だけの別ウィンドウ。
// DB はこの Mac のアプリの中だけ（ほかでは何も出さない）
import { Database, Eye, Table2 } from "lucide-react";
import type { Project } from "@shared/projects/types";
import { DB_ENGINE_LABELS, DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";
import { useQuery } from "@/foundation/ui/query";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { EMPTY_ROWS, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { NO_PROJECT_ID, PlaceChip, recentProjectIds, recentRowParts, useToolPanelPlace, useToolViewRecents, viewRowOpeners, type ProjectRecent } from "@/features/projects/ui";
import { databaseView } from "./client/projectViews";
import { loadDbFindSources } from "./client/dbFindSources";
import { objectPathLabel } from "./dbFormat";
import { dbConnectionIdOf, dbConnectionRecentRef, dbConnectionRequest, dbTableOf, dbTableRecentRef, dbTableRequest, dbTablesOf, type DbTableTarget } from "./dbPaletteModel";
import { useDbConnectedIds, useDbConnections, useDbConnectionsOf } from "./state/connectionsStore";
import { dbSurfaceKey } from "./state/surface";
import { storage } from "./storage";

/** テーブル・ビューの 1 行（手がかりに接続の名前と場所） */
function tableRow(project: Project, t: DbTableTarget, connection: DbConnection | undefined, worktree: string | null, recent: boolean): PaletteItem {
  const where = objectPathLabel(t.path);
  return {
    key: `dbTable:${project.id}:${worktree ?? ""}:${t.connectionId}:${where}:${t.object}:${t.name}`,
    label: t.name,
    text: t.name,
    hint: [connection?.name, where].filter(Boolean).join(" · "),
    icon: t.object === "view" ? <Eye size={15} aria-hidden /> : <Table2 size={15} aria-hidden />,
    recent: dbTableRecentRef(project.id, t, worktree),
    ...viewRowOpeners(project, databaseView.id, dbTableRequest(t, worktree)),
    ...(recent ? recentRowParts(project, worktree) : {}),
  };
}

/** 接続の 1 行（手がかりに DB の種類と環境。種類の名前でも当てる） */
function connectionRow(project: Project, c: DbConnection, worktree: string | null, recent: boolean, connected: boolean): PaletteItem {
  return {
    key: `dbConnection:${project.id}:${worktree ?? ""}:${c.id}`,
    label: c.name,
    text: c.name,
    hint: [DB_ENGINE_LABELS[c.engine], DB_ENVIRONMENT_LABELS[c.environment], connected ? "つないでいる" : null].filter(Boolean).join(" · "),
    extras: [DB_ENGINE_LABELS[c.engine]],
    icon: <Database size={15} aria-hidden />,
    recent: dbConnectionRecentRef(project.id, c.id, worktree),
    ...viewRowOpeners(project, databaseView.id, dbConnectionRequest(c.id, worktree)),
    ...(recent ? recentRowParts(project, worktree) : {}),
  };
}

/** 最近開いたもの（kind の種類）と、その接続の一覧（もう消した接続の行は出さない。届くまでは出さない） */
function useDbRecents(kind: "dbTable" | "dbConnection", enabled: boolean) {
  const recents = useToolViewRecents(kind, enabled);
  const connectionsOf = useDbConnectionsOf(recentProjectIds(recents), enabled);
  /** 最近開いたもの 1 件の接続（もうない・まだ届いていなければ undefined） */
  const connectionOf = ({ project }: ProjectRecent, connectionId: number | null) => (connectionId === null ? undefined : connectionsOf(project.id)?.find((c) => c.id === connectionId));
  return { recents, connectionOf };
}

/** ⌘K の「DB のテーブル」の節（enabled の間だけ、いまつないでいる接続のテーブル・ビューを読む。開くたびに取り直し、届くまでは前の一覧で探す） */
export function useDbTableSection(enabled: boolean): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace(on);
  const active = on && place !== null;
  const projectId = place?.project.id ?? NO_PROJECT_ID;
  const connections = useDbConnections(projectId, active).data;
  const connected = useDbConnectedIds(projectId, active).data;
  // 読む場所はツールパネルの DB の木で開いている場所（「テーブル・列を探す」と同じ）
  const [treeOpen] = useSetting(storage.settings.treeOpen(dbSurfaceKey({ kind: "side", projectId })));
  const targets = (connections ?? []).filter((c) => connected?.includes(c.id));
  const worktree = place?.worktree ?? null;
  const { data: loaded, loading } = useQuery(
    active && targets.length > 0 ? ["db-palette-tables", projectId, worktree, targets.map((c) => c.id).join(","), JSON.stringify(treeOpen)] : null,
    () => loadDbFindSources({ projectId, connections: targets, treeOpen, worktreeOf: () => worktree, columns: false }),
    { keepPrevious: true },
  );
  const { recents, connectionOf } = useDbRecents("dbTable", active);
  if (!active || !place) return EMPTY_ROWS;
  const byId = new Map((connections ?? []).map((c) => [c.id, c]));
  const items = targets.length > 0 && loaded ? dbTablesOf(loaded.sources).map((t) => tableRow(place.project, t, byId.get(t.connectionId), worktree, false)) : [];
  const recentRows = recents.flatMap((r) => {
    const table = dbTableOf(r.entry);
    const connection = table ? connectionOf(r, table.connectionId) : undefined;
    return table && connection ? [tableRow(r.project, table, connection, r.entry.worktree ?? null, true)] : [];
  });
  return {
    items,
    recentRows,
    chip: <PlaceChip projectId={place.project.id} worktree={worktree} />,
    loading: targets.length > 0 && loading && !loaded,
    ...(loaded && loaded.failed > 0 ? { note: `${loaded.failed} か所は読めませんでした` } : {}),
  };
}

/** ⌘K の「DB の接続」の節（ツールバーのプロジェクトの接続。enabled の間だけ一覧を読む） */
export function useDbConnectionSection(enabled: boolean): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace(on);
  const active = on && place !== null;
  const projectId = place?.project.id ?? NO_PROJECT_ID;
  const { data: connections, loading } = useDbConnections(projectId, active);
  const connected = useDbConnectedIds(projectId, active).data;
  const { recents, connectionOf } = useDbRecents("dbConnection", active);
  if (!active || !place) return EMPTY_ROWS;
  const items = (connections ?? []).map((c) => connectionRow(place.project, c, place.worktree, false, connected?.includes(c.id) ?? false));
  const recentRows = recents.flatMap((r) => {
    const connection = connectionOf(r, dbConnectionIdOf(r.entry));
    return connection ? [connectionRow(r.project, connection, r.entry.worktree ?? null, true, false)] : [];
  });
  return {
    items,
    recentRows,
    chip: <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: loading && !connections,
  };
}
