import type { DatabaseSync } from "node:sqlite";
import type { WorktreeCleanupLeftover } from "@shared/worktrees/cleanup";
import { worktreeCleanupLeftoversTable } from "@/features/worktrees/core/schema";

/** できなかった後片付け（worktree_cleanup_leftovers の表）。知らせは出さない（画面は起動したときに GET で読む） */
export function createCleanupLeftoverStore(db: DatabaseSync) {
  const rows = worktreeCleanupLeftoversTable.on(db);
  return {
    list: (): WorktreeCleanupLeftover[] => rows.list(),
    /** 覚える（同じ後片付けの前のものは置き換える = 打ち切ったあとに済んだ手順を外す） */
    put(leftover: Omit<WorktreeCleanupLeftover, "created_at">): void {
      rows.remove(leftover.id);
      rows.insert(leftover);
    },
    remove: (id: string): boolean => rows.remove(id),
  };
}
