// ワークツリーの置き場所の見分け（サブエージェントのもの・Kickoff が作ったもの・入れ子）
import fs from "node:fs";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { worktreesDirOf } from "@/foundation/core/workplace/worktrees";

/** AI のサブエージェントのワークツリー（Claude Code が、作業場所の中のここに作る） */
export const isSubagentWorktree = (root: string): boolean => root.includes(`${path.sep}.claude${path.sep}worktrees${path.sep}`);

/** Kickoff（とそのサブエージェント）が作る場所にあるか。ほかは、ターミナルやほかのアプリで作ったもの */
export const isMadeHere = (root: string, list: readonly GitWorktree[]): boolean =>
  isSubagentWorktree(root) || list.some((w) => w.main && isInside(realPathLoose(worktreesDirOf(w.root)), realPathLoose(root)));

/** フォルダの深さ（内側のものほど大きい。パスの長さでは、リンクを通した書き方で入れ替わる） */
export const depthOf = (root: string): number => realPathLoose(root).split(path.sep).length;

/** 実体の番号（ない・読めなければ null） */
function entryOf(p: string): string | null {
  try {
    const { dev, ino } = fs.lstatSync(p);
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}

/**
 * 上にあるフォルダの全部の実体（自分は入れない）。大文字・小文字を区別しないディスクでは、綴りが違っても同じフォルダなので、
 * 入れ子はパスの文字で比べない（見落とすと、中のものが変更ごと消える）
 */
function aboveOf(p: string): Set<string> {
  const found = new Set<string>();
  for (const start of new Set([path.resolve(p), realPathLoose(p)])) {
    for (let at = path.dirname(start); path.dirname(at) !== at; at = path.dirname(at)) {
      const entry = entryOf(at);
      if (entry !== null) found.add(entry);
    }
  }
  return found;
}

/** その作業場所を中に入れている、いちばん外側のワークツリー（本体は除く。なければ自分） */
export function outermostOf(root: string, list: readonly GitWorktree[]): string {
  const above = aboveOf(root);
  const outer = list.filter((w) => !w.main && above.has(entryOf(w.root) ?? ""));
  return outer.map((w) => w.root).toSorted((a, b) => depthOf(a) - depthOf(b))[0] ?? root;
}

/** 中にある、ほかの作業場所（本体も。フォルダのなくなった記録は除く）を返す関数。外側をフォルダごと動かすと、中のものは Git とのつながりが切れる */
export function nestedFinder(list: readonly GitWorktree[]): (root: string) => GitWorktree[] {
  const known = [...new Map(list.map((w) => [w.root, w])).values()].filter((w) => fs.existsSync(w.root)).map((worktree) => ({ worktree, above: aboveOf(worktree.root) }));
  return (root) => {
    const own = entryOf(root);
    return own === null ? [] : known.filter((k) => k.above.has(own)).map((k) => k.worktree);
  };
}

/** ディスクにある名前の綴りに直した実体のパス（realpathSync は、打った綴りのまま返す） */
function spelledPath(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return realPathLoose(p);
  }
}

/** root から見た、中のフォルダの相対パス（git に渡すので、git が見る綴りにする） */
export const insidePath = (root: string, inner: string): string => path.relative(spelledPath(root), spelledPath(inner));
