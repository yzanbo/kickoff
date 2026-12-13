import type { GitRefs } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";

type Branch = GitRefs["branches"][number];

/** ワークツリーの行（そのワークツリーで取り出しているブランチ。ブランチから外れていれば undefined） */
export interface WorktreeRow {
  worktree: GitWorktree;
  branch?: Branch;
}

/**
 * 履歴の左の一覧のブランチを、取り出している作業場所で分ける。
 * 本体 = 本体で取り出しているブランチ（先頭）と、どこにも取り出していないブランチ / ワークツリー = 本体以外のワークツリーごとに、取り出しているブランチ。
 * match に合うものだけ（ワークツリーはブランチ名、ブランチがなければフォルダで絞る）
 */
export function groupBranches(branches: readonly Branch[], worktrees: readonly GitWorktree[], match: (name: string) => boolean): { main: Branch[]; worktrees: WorktreeRow[] } {
  const mainBranch = worktrees.find((w) => w.main)?.branch ?? null;
  const others = worktrees.filter((w) => !w.main);
  const inWorktree = new Set(others.map((w) => w.branch).filter((b): b is string => b !== null));
  const main = branches.filter((b) => !inWorktree.has(b.name) && match(b.name)).sort((a, b) => Number(b.name === mainBranch) - Number(a.name === mainBranch));
  const rows = others
    .filter((w) => match(w.branch ?? w.path))
    .map((worktree) => ({ worktree, ...(worktree.branch ? { branch: branches.find((b) => b.name === worktree.branch) } : {}) }));
  return { main, worktrees: rows };
}

/**
 * ⌘K で頼まれたブランチを選ぶ左の一覧の行と、そのコミット（本体以外のワークツリーで取り出しているブランチはワークツリーの行、ほかはブランチの行。
 * 鍵は HistorySidebar の行と同じ形）。もうないブランチは null
 */
export function branchPick(name: string, branches: readonly Branch[], worktrees: readonly GitWorktree[]): { key: string; hash: string } | null {
  const tree = worktrees.find((w) => !w.main && w.branch === name);
  if (tree) return { key: `worktree:${tree.path}`, hash: tree.head };
  const found = branches.find((b) => b.name === name);
  return found ? { key: `branch:${name}`, hash: found.hash } : null;
}

/** 左の一覧で選んでいるブランチ（押した行がブランチかワークツリーの行で、表でもその行のコミットを選んでいる間だけ。ほかは null） */
export function pickedBranchOf(key: string | null, hash: string | undefined, branches: readonly Branch[], worktrees: readonly GitWorktree[]): string | null {
  if (!key || !hash) return null;
  const name = key.startsWith("branch:") ? key.slice("branch:".length) : (worktrees.find((w) => `worktree:${w.path}` === key)?.branch ?? null);
  if (name === null) return null;
  const picked = branchPick(name, branches, worktrees);
  return picked?.key === key && picked.hash === hash ? name : null;
}
