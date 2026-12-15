// database がプロジェクトの画面の表（projectViews）に出す画面の中身
import type { ProjectViewContext } from "@/features/projects/ui";
import { dbSurfaceKey, type DbSurface } from "@/features/database/ui/state/surface";
import { LazyDatabaseClient } from "./LazyDatabaseClient";
import { useDbOpenRequest } from "./useDbOpenRequest";

/**
 * SQLite のファイルは、見ている作業場所の中を開く。開いているタブ・木の開き具合は置き場所ごとに覚える（ツールパネルはプロジェクトごと、
 * ツールパネルの DB だけの別ウィンドウはツールパネルと別）。作業場所を変えたら初めから。
 * ⌘K で選んだ接続・テーブルの頼みは、ツールパネルがその作業場所に切り替えてから渡す
 */
export function DatabaseViewPage({ project, worktree, windowed, request, visible }: ProjectViewContext) {
  const surface: DbSurface = { kind: windowed ? "window" : "side", projectId: project.id };
  useDbOpenRequest(dbSurfaceKey(surface), request?.kind === "dbConnection" || request?.kind === "dbTable" || request?.kind === "dbSql" ? request : undefined);
  return <LazyDatabaseClient key={worktree ?? ""} projectId={project.id} surface={surface} worktree={worktree} shown={visible !== false} />;
}
