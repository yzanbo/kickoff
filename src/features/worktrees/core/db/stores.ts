import type { DatabaseSync } from "node:sqlite";
import { createCleanupLeftoverStore } from "./cleanupLeftovers";
import { createWorktreeBaseStore } from "./worktreeBases";
import { createWorktreeColorStore } from "./worktreeColors";
import { createWorktreeEnvStore } from "./worktreeEnvs";

/** ワークツリーの表の店（実行環境と色 = 同じ worktrees の表・新しいブランチの元・できなかった後片付け）。createWorktrees が作る */
export function createWorktreeStores(db: DatabaseSync) {
  return { worktreeEnvs: createWorktreeEnvStore(db), worktreeColors: createWorktreeColorStore(db), worktreeBases: createWorktreeBaseStore(db), cleanupLeftovers: createCleanupLeftoverStore(db) };
}

export type WorktreeStores = ReturnType<typeof createWorktreeStores>;
