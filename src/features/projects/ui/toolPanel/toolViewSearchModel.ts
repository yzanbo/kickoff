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

/**
 * ⌘K が画面の中のものを探す作業場所（null は本体・undefined はまだ分からない）: 中身が作業場所を持つ別ウィンドウ（チャット・ファイル・変更・
 * ツールパネルとその画面の別ウィンドウ）はその作業場所（declared）、本体のウィンドウはこのウィンドウのツールパネルの作業場所（local）、
 * ほかの別ウィンドウ（ノート・ターミナルなど）はツールパネルを描くウィンドウに聞いた作業場所（asked。届くまで undefined）
 */
export function searchedWorktree({
  popout,
  declared,
  local,
  asked,
}: {
  popout: boolean;
  declared: string | null | undefined;
  local: string | undefined;
  asked: string | null | undefined;
}): string | null | undefined {
  if (declared !== undefined) return declared;
  if (!popout) return local ?? null;
  return asked;
}
