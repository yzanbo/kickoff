// 使用容量の画面に出す、ワークツリーを消すと失うもの（一覧の変更の数と、確かめで見せて消す直前に比べる印）
import path from "node:path";
import { countOnlyHere } from "@/features/worktrees/core/loss";
import { nestedIn } from "@/features/worktrees/core/placement";
import { branchHeadOf, changedCount } from "@/foundation/core/workplace/reads";
import type { WorktreePlace } from "./places";

/** 確かめで見せたときの様子 */
export interface WorktreeMark {
  branch: string | null;
  tip: string | null;
  /** コミットしていない変更の数（数えられなければ null） */
  changes: number | null;
  /** ブランチから外れていて、どこにもないコミットの数（数えられなければ null） */
  onlyHere: number | null;
}

/**
 * コミットしていない変更の数（数えられなければ null）。中のワークツリーは、別に数えるので除く
 * （含めると、内側から消したときに外側の数が変わり、見せた数と違うとして残る）。
 * .git のないものは数えない（上のフォルダのリポジトリを数えてしまう）
 */
export const changesOf = async ({ worktree, list, leftover, missingVolume, unreadable }: WorktreePlace): Promise<number | null> => {
  if (leftover || missingVolume !== null) return 0;
  if (unreadable !== null) return null;
  return changedCount(worktree.root, { without: nestedIn(worktree.root, list).map((w) => path.relative(worktree.root, w.root)) }).catch(() => null);
};

export async function markOf(place: WorktreePlace): Promise<WorktreeMark> {
  const { worktree, projects } = place;
  const { branch, head } = worktree;
  const repo = projects[0].repo_path;
  const tip = branch === null ? head || null : ((await branchHeadOf(repo, branch))?.tip ?? null);
  const onlyHere = branch === null && tip !== null ? await countOnlyHere(repo, tip, true, { branches: [], remotes: [] }).catch(() => null) : 0;
  return { branch, tip, changes: await changesOf(place), onlyHere };
}

/** 見せていない・読めないなら null */
export function readMark(seen: string | null): WorktreeMark | null {
  return seen === null ? null : (JSON.parse(seen) as WorktreeMark);
}
