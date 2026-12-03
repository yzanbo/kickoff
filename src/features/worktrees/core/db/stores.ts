import type { DatabaseSync } from "node:sqlite";
import { createCleanupLeftoverStore } from "./cleanupLeftovers";
import { createWorktreeColorStore } from "./worktreeColors";
import { createWorktreeEnvStore } from "./worktreeEnvs";

/** ワークツリーの表の店（実行環境と色 = 同じ worktrees の表・できなかった後片付け）。createWorktrees が作る */
export function createWorktreeStores(db: DatabaseSync) {
  return { worktreeEnvs: createWorktreeEnvStore(db), worktreeColors: createWorktreeColorStore(db), cleanupLeftovers: createCleanupLeftoverStore(db) };
}

export type WorktreeStores = ReturnType<typeof createWorktreeStores>;
