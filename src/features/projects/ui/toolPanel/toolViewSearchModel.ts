// ⌘K の画面の中のもの（ファイル・コミット・ブランチ・DB など、ツールパネルの画面の中のもの）の計算（純粋）: 最近開いたもののうち、まだ開けるもの
import type { RecentEntry } from "@/features/palette/ui";
import type { GitWorktree } from "@shared/foundation/workplace";
import { isGoneWorktree } from "@/foundation/ui/workplace/workplace";

/**
 * 最近開いたもののうち、まだ開けるもの: プロジェクトがあってツールパネルの画面を持つ（共通には画面の中のものの画面がない）・
 * 開いた作業場所のワークツリーが片付けられていない（ワークツリーの一覧を読む前は決めない）
 */
export function openableRecents(
  entries: readonly RecentEntry[],
  { isUserProject, worktreesOf }: { isUserProject: (projectId: number) => boolean; worktreesOf: (projectId: number) => readonly GitWorktree[] | undefined },
): RecentEntry[] {
  return entries.filter((e) => e.projectId !== null && isUserProject(e.projectId) && !isGoneWorktree(worktreesOf(e.projectId), e.worktree ?? null));
}
