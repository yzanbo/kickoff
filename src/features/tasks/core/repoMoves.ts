// プロジェクトの本体のフォルダを変えたときの、記録した作業場所（実装した作業場所・レビューの作業場所）の付け替え
import type { DatabaseSync } from "node:sqlite";
import type { Project } from "@shared/projects/types";
import { createWorkplaceRecordStore } from "./db/workplaceRecords";
import type { TaskService } from "./service";

/**
 * ワークツリーのパスの付け替え表（projects の afterRepoMove と同じもの。チャットの作業場所の付け替えと同じ表）で、記録を新しいパスへ付け替える。
 * 付け替え先のない記録（ほかのリポジトリへ変えた・新しいフォルダの側にワークツリーがない）は変えない（確認できない作業場所として見せ、レビューを始めない）。
 * 変えたタスクは控えを書き直して知らせる（開いているタスク詳細が取り直し、照合で止めた送信待ちも照らし直して続きを送る）
 */
export function createTaskRepoMoves(d: { db: DatabaseSync; service: Pick<TaskService, "tasks" | "afterTaskChange"> }) {
  const records = createWorkplaceRecordStore(d.db);
  return async (project: Project, moves: ReadonlyMap<string, string | null>): Promise<void> => {
    const targets = new Map<string, string>();
    for (const [from, to] of moves) if (to !== null && to !== from) targets.set(from, to);
    if (targets.size === 0) return;
    for (const id of records.replaceWorktrees(project.id, targets)) {
      const t = d.service.tasks.byId(id);
      if (t) await d.service.afterTaskChange(project, t);
    }
  };
}
