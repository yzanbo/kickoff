// ワークツリーの置き場所の見分け（サブエージェントのもの・Kickoff が作ったもの・入れ子）
import { existsSync } from "node:fs";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { worktreesDirOf } from "@/foundation/core/workplace/worktrees";

/** AI のサブエージェントのワークツリー（Claude Code が、作業場所の中のここに作る） */
export const isSubagentWorktree = (root: string): boolean => root.includes(`${path.sep}.claude${path.sep}worktrees${path.sep}`);

/** Kickoff（とそのサブエージェント）が作る場所にあるか。ほかは、ターミナルやほかのアプリで作ったもの */
export const isMadeHere = (root: string, list: readonly GitWorktree[]): boolean =>
  isSubagentWorktree(root) || list.some((w) => w.main && isInside(realPathLoose(worktreesDirOf(w.root)), realPathLoose(root)));

/** その作業場所を中に入れている、いちばん外側のワークツリー（本体は除く。なければ自分） */
export function outermostOf(root: string, list: readonly GitWorktree[]): string {
  const real = realPathLoose(root);
  const outer = list.filter((w) => !w.main && w.root !== root && isInside(realPathLoose(w.root), real));
  return outer.map((w) => w.root).toSorted((a, b) => a.length - b.length)[0] ?? root;
}

/** 中にある、ほかの作業場所（本体も。フォルダのなくなった記録は除く）。外側をフォルダごと動かすと、中のものは Git とのつながりが切れる */
export function nestedIn(root: string, list: readonly GitWorktree[]): GitWorktree[] {
  const outer = realPathLoose(root);
  return list.filter((w) => w.root !== root && existsSync(w.root) && isInside(outer, realPathLoose(w.root)));
}
