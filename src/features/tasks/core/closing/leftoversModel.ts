// タスクに残っているワークツリーとブランチを選ぶ決まり（DB も Git も読まない。材料は leftovers.ts が集める）。計画を作るときと、押したあとの確かめで同じものを通す
import type { GitWorktree } from "@shared/foundation/workplace";
import { closingKey } from "@shared/tasks/closing";
import { remoteTargetOf, type RemoteBranchTarget } from "@shared/worktrees/remoteBranch";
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
  /** いまのリモートの名前と、GitHub のリポジトリ（「ホスト/持ち主/名前」。GitHub でなければ null） */
  remotes: ReadonlyMap<string, string | null>;
}

/** 残っているもの（record = ブランチの記録。いま使っているワークツリーは null のこともある） */
export type Leftover =
  | { kind: "worktree"; worktree: GitWorktree; used_before: boolean; record: TaskBranchRecord | null }
  | { kind: "branch"; branch: string; record: TaskBranchRecord }
  /** 手元にはもうない。GitHub に残っているかは、まだ分からない */
  | { kind: "remote_branch"; target: RemoteBranchTarget; crossed: string | null; record: TaskBranchRecord };

/**
 * 手元にないブランチの、GitHub 側の相手（記録したときと同じリポジトリだと分かるときだけ。本体を別のリポジトリに変えたあと、同じ名前の関係ないブランチを
 * 出さないため）。先のコミットでは見分けない（手元のブランチを消したあと git が掃除すると、正しいものでもなくなる）
 */
function remoteOnly(record: TaskBranchRecord, remotes: LeftoverFacts["remotes"]): Leftover[] {
  const { name, remote, remote_branch, remote_repo } = record;
  const tracking = remote !== null && remote_branch !== null ? { remote, branch: remote_branch, gone: false } : null;
  const { target, crossed } = remoteTargetOf(name, tracking, [...remotes.keys()]);
  return target && remote_repo !== null && remotes.get(target.remote) === remote_repo ? [{ kind: "remote_branch", target, crossed, record }] : [];
}

/**
 * 残っているもの。1 つのブランチは 1 つにだけ出す（ワークツリー → 手元のブランチ → GitHub 側の順に当てる）。つないだチャットが使っているワークツリーは、
 * 記録がなくても・隠すブランチでも出す
 */
export function leftoversOf(f: LeftoverFacts): Leftover[] {
  const recordOf = (branch: string | null) => f.records.find((r) => r.name === branch) ?? null;
  const used = f.worktrees.filter((w) => !w.main && f.linkedPaths.has(w.path));
  const before = f.records.flatMap((record): Leftover[] => {
    const { name } = record;
    if (f.hidden.has(name) || used.some((w) => w.branch === name)) return [];
    const holder = f.worktrees.find((w) => w.branch === name);
    if (!holder && !f.locals.has(name)) return remoteOnly(record, f.remotes);
    if (holder?.main || f.foreign.has(name)) return [];
    return [holder ? { kind: "worktree", worktree: holder, used_before: true, record } : { kind: "branch", branch: name, record }];
  });
  return [...used.map((worktree): Leftover => ({ kind: "worktree", worktree, used_before: false, record: recordOf(worktree.branch) })), ...before];
}

/** 残っているものの鍵（計画の項目と、画面が選んだものの closingKey と同じ） */
export function leftoverKey(left: Leftover): string {
  if (left.kind === "worktree") return closingKey({ kind: left.kind, path: left.worktree.path });
  return closingKey(left.kind === "branch" ? left : { kind: left.kind, ...left.target });
}
