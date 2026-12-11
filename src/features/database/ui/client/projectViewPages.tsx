// database がプロジェクトの画面の表（projectViews）に出す画面の中身
import type { ProjectViewContext } from "@/features/projects/ui";
import { LazyDatabaseClient } from "./LazyDatabaseClient";

/**
 * SQLite のファイルは、見ている作業場所の中を開く。開いているタブ・木の開き具合は置き場所ごとに覚える（ツールパネルはプロジェクトごと、
 * チャットの右の欄はチャットごと。右の欄は別ウィンドウと同じ。ツールパネルの DB だけの別ウィンドウはツールパネルと別）。作業場所を変えたら初めから
 */
export function DatabaseViewPage({ place, project, chatId, worktree, windowed }: ProjectViewContext) {
  return <LazyDatabaseClient key={worktree ?? ""} projectId={project.id} surface={place === "toolPanel" ? { kind: windowed ? "window" : "side", projectId: project.id } : { kind: "chat", chatId: chatId ?? 0 }} worktree={worktree} />;
}
