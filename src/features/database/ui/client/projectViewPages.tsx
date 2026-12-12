// database がプロジェクトの画面の表（projectViews）に出す画面の中身
import type { ProjectViewContext } from "@/features/projects/ui";
import { dbSurfaceKey, type DbSurface } from "@/features/database/ui/state/surface";
import { LazyDatabaseClient } from "./LazyDatabaseClient";
import { useDbOpenRequest } from "./useDbOpenRequest";

/**
 * SQLite のファイルは、見ている作業場所の中を開く。開いているタブ・木の開き具合は置き場所ごとに覚える（ツールパネルはプロジェクトごと、
 * チャットの右の欄はチャットごと。右の欄は別ウィンドウと同じ。ツールパネルの DB だけの別ウィンドウはツールパネルと別）。作業場所を変えたら初めから。
 * ⌘K で選んだ接続・テーブルの頼みは、頼みのものがある作業場所に切り替わってから受ける
 */
export function DatabaseViewPage({ place, project, chatId, worktree, windowed, request, stale, visible }: ProjectViewContext) {
  const surface: DbSurface = place === "toolPanel" ? { kind: windowed ? "window" : "side", projectId: project.id } : { kind: "chat", chatId: chatId ?? 0 };
  const wanted = !stale && (request?.kind === "dbConnection" || request?.kind === "dbTable") && (request.worktree ?? null) === worktree ? request : undefined;
  useDbOpenRequest(dbSurfaceKey(surface), wanted);
  return <LazyDatabaseClient key={worktree ?? ""} projectId={project.id} surface={surface} worktree={worktree} shown={visible !== false} />;
}
