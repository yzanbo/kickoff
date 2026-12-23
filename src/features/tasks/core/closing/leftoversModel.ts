// タスクに残っているワークツリーとブランチを選ぶ決まり（DB も Git も読まない。材料は leftovers.ts が集める）。計画を作るときと、押したあとの確かめで同じものを通す
import type { GitWorktree } from "@shared/foundation/workplace";
import type { TaskBranchRecord } from "@/features/tasks/core/db/taskBranches";

/** 選ぶ材料 */
export interface LeftoverFacts {
  /** このタスクのブランチの記録 */
  records: readonly TaskBranchRecord[];
  /** いまのワークツリー（本体も） */
  worktrees: readonly GitWorktree[];
  /** つないだチャットの作業場所 */
  linkedPaths: ReadonlySet<string | null>;
  /** 手元のブランチ */
  locals: ReadonlySet<string>;
  /** 出さないブランチ（既定のブランチ・ほかの終わっていないタスクのチャットが使っている・リベースの途中） */
  hidden: ReadonlySet<string>;
  /** 記録した先のコミットが、いまのリポジトリにないブランチ（本体を別のリポジトリに変える前の記録。同じ名前でも関係がない） */
  foreign: ReadonlySet<string>;
}

/** 残っているもの（record = ブランチの記録。いま使っているワークツリーは null のこともある） */
export type Leftover =
  | { kind: "worktree"; worktree: GitWorktree; used_before: boolean; record: TaskBranchRecord | null }
  | { kind: "branch"; branch: string; record: TaskBranchRecord };

/**
 * 残っているもの。1 つのブランチは 1 つにだけ出す（ワークツリー → 手元のブランチの順に当てる）。つないだチャットが使っているワークツリーは、
 * 記録がなくても・隠すブランチでも出す
 */
export function leftoversOf(f: LeftoverFacts): Leftover[] {
  const recordOf = (branch: string | null) => f.records.find((r) => r.name === branch) ?? null;
  const used = f.worktrees.filter((w) => !w.main && f.linkedPaths.has(w.path));
  const before = f.records.flatMap((record): Leftover[] => {
    const { name } = record;
    if (f.hidden.has(name) || f.foreign.has(name) || used.some((w) => w.branch === name)) return [];
    const holder = f.worktrees.find((w) => w.branch === name);
    if (holder) return holder.main ? [] : [{ kind: "worktree", worktree: holder, used_before: true, record }];
    return f.locals.has(name) ? [{ kind: "branch", branch: name, record }] : [];
  });
  return [...used.map((worktree): Leftover => ({ kind: "worktree", worktree, used_before: false, record: recordOf(worktree.branch) })), ...before];
}
