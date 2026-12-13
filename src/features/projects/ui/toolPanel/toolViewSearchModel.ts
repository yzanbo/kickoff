// ⌘K の画面の中のもの（ファイル・コミット・ブランチ・DB など、ツールパネルの画面の中のもの）の計算（純粋）: 最近開いたものとそのプロジェクトの組・
// そのうちまだ開けるもの・読みに行くプロジェクト・探す作業場所
import type { Project } from "@shared/projects/types";
import { isUserProject } from "@shared/projects/kinds";
import type { GitWorktree } from "@shared/foundation/workplace";
import { isGoneWorktree } from "@/foundation/ui/workplace/workplace";
import type { RecentEntry } from "@/features/palette/ui";

/** 最近開いたもの 1 件と、そのプロジェクト（行の印・開く所に使う） */
export interface ProjectRecent {
  entry: RecentEntry;
  project: Project;
}

/** 最近開いたものを、そのプロジェクトと組にする（新しい順のまま。プロジェクトのないもの・もうないプロジェクトのものは除く） */
export function projectRecents(entries: readonly RecentEntry[], projectOf: (id: number) => Project | undefined): ProjectRecent[] {
  return entries.flatMap((entry) => {
    const project = entry.projectId === null ? undefined : projectOf(entry.projectId);
    return project ? [{ entry, project }] : [];
  });
}

/**
 * 最近開いたもののうち、まだ開けるもの: ツールパネルの画面を持つプロジェクト（共通には画面の中のものの画面がない）で、
 * 開いた作業場所のワークツリーが片付けられていない（ワークツリーの一覧を読む前は決めない）
 */
export function openableRecents(recents: readonly ProjectRecent[], worktreesOf: (projectId: number) => readonly GitWorktree[] | undefined): ProjectRecent[] {
  return recents.filter(({ entry, project }) => isUserProject(project) && !isGoneWorktree(worktreesOf(project.id), entry.worktree ?? null));
}

/** 読みに行くプロジェクトの ID（探しているプロジェクト here を先に、最近開いたもののプロジェクトを 1 つずつ） */
export const recentProjectIds = (recents: readonly { project: Pick<Project, "id"> }[], here?: Pick<Project, "id"> | null): number[] =>
  [...new Set([...(here ? [here.id] : []), ...recents.map((r) => r.project.id)])];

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
