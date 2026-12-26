// 使用容量の画面に出す、ワークツリーを消すと失うもの（一覧の変更の数と、確かめで見せて消す直前に比べる印）
import { adminOnlyIn } from "@/features/worktrees/core/adminOnly";
import { countOnlyHere } from "@/features/worktrees/core/loss";
import { insidePath } from "@/features/worktrees/core/placement";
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
  /** ブランチの先を読めなかった（tip は分からない。あとで比べられないので、消さずに残す） */
  unread?: true;
}

/**
 * コミットしていない変更の数（数えられなければ null）。中のワークツリーは、別に数えるので除く
 * （含めると、内側から消したときに外側の数が変わり、見せた数と違うとして残る）。
 * .git のないものは数えない（上のフォルダのリポジトリを数えてしまう）
 */
export const changesOf = async ({ worktree, inner, leftover, missingVolume, unreadable }: WorktreePlace): Promise<number | null> => {
  if (leftover || missingVolume !== null) return 0;
  if (unreadable !== null) return null;
  return changedCount(worktree.root, { without: inner.map((w) => insidePath(worktree.root, w.root)) }).catch(() => null);
};

/** 変更の数にもブランチのコミットにも出ない、消すと失うもの（adminOnlyIn。調べられなければ null） */
export const hiddenOf = async ({ worktree, leftover, missingVolume }: WorktreePlace): Promise<string[] | null> => (leftover || missingVolume !== null ? [] : adminOnlyIn(worktree.root).catch(() => null));

export async function markOf(place: WorktreePlace): Promise<WorktreeMark> {
  const { worktree, projects } = place;
  const { branch, head } = worktree;
  const repo = projects[0].repo_path;
  const found = branch === null ? { tip: head } : await branchHeadOf(repo, branch).catch(() => undefined);
  const tip = found?.tip || null;
  const onlyHere = branch === null && tip !== null ? await countOnlyHere(repo, tip, true, { branches: [], remotes: [] }).catch(() => null) : 0;
  return { branch, tip, changes: await changesOf(place), onlyHere, ...(found === undefined ? { unread: true as const } : {}) };
}

/** 見せていない・読めないなら null */
export function readMark(seen: string | null): WorktreeMark | null {
  return seen === null ? null : (JSON.parse(seen) as WorktreeMark);
}
