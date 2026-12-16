// 記録した作業場所（tasks の実装した作業場所・task_reviews のレビューの作業場所）のワークツリーのパスを付け替える店。知らせと控えは repoMoves.ts が出す
import type { DatabaseSync } from "node:sqlite";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewsTable, tasksTable } from "@/features/tasks/core/schema";

export function createWorkplaceRecordStore(db: DatabaseSync) {
  const tasks = tasksTable.on(db);
  const reviews = taskReviewsTable.on(db);
  return {
    /**
     * そのプロジェクトで、moves の前のパスを記録したものを後ろのパスへ付け替え、変えたタスクの ID を返す。
     * 先に全部を読んでから書く（後ろのパスがほかの前のパスと同じでも、付け替えたものをもう一度付け替えない）
     */
    replaceWorktrees(projectId: number, moves: ReadonlyMap<string, string>): number[] {
      return tx(db, () => {
        const implRows = tasks.list("project_id = ? AND impl_worktree_path IS NOT NULL", [projectId]);
        const reviewRows = reviews.list("worktree_path IS NOT NULL AND task_id IN (SELECT id FROM tasks WHERE project_id = ?)", [projectId]);
        const changed = new Set<number>();
        for (const t of implRows) {
          const to = moves.get(t.impl_worktree_path!);
          if (to === undefined) continue;
          tasks.update(t.id, { impl_worktree_path: to });
          changed.add(t.id);
        }
        for (const r of reviewRows) {
          const to = moves.get(r.worktree_path!);
          if (to === undefined) continue;
          reviews.update(r.id, { worktree_path: to });
          changed.add(r.task_id);
        }
        return [...changed];
      });
    },
  };
}
