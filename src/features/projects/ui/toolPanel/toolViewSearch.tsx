// ⌘K の画面の中のもの（ファイル・コミット・ブランチ・DB など）の持ち主が使う、ツールパネルと同じ決まり: 探す所（ツールバーのプロジェクトの、
// ツールパネルの作業場所に付く画面がいま見ている作業場所）・最近開いたもののうちまだ開けるもの・作業場所のチップ（計算は ./toolViewSearchModel.ts）
import type { Project } from "@shared/projects/types";
import { isUserProject } from "@shared/projects/kinds";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import { useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { useRecentOf, type RecentEntry } from "@/features/palette/ui";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { useToolBarProject } from "./toolBarViews";
import { openableRecents } from "./toolViewSearchModel";
import { useToolPanelWorktree } from "./useToolPanelWorktree";

/** 画面の中のものを探す所（プロジェクトと作業場所。本体の作業場所は null） */
export interface ToolPanelPlace {
  project: Project;
  worktree: string | null;
}

/** プロジェクトがないときに hook が読む ID（どの保存の値も指さない） */
const NO_PROJECT = -1;
const NO_IDS: readonly number[] = [];

/** 画面の中のものを探す所: ツールバーのプロジェクトと、ツールパネルの作業場所に付く画面がいま見ている作業場所（プロジェクトがない・共通なら null。共通には画面の中のものの画面がない） */
export function useToolPanelPlace(): ToolPanelPlace | null {
  const { projectsById } = useProjects();
  const projectId = useToolBarProject();
  const [worktree] = useToolPanelWorktree(projectId ?? NO_PROJECT);
  const project = projectId === undefined ? undefined : projectsById.get(projectId);
  if (!project || !isUserProject(project)) return null;
  return { project, worktree: worktree ?? null };
}

/** 最近開いたもののうち、その種類でまだ開けるもの（新しい順。enabled でない間はワークツリーの一覧を読まない） */
export function useToolViewRecents(kind: string, enabled: boolean): RecentEntry[] {
  const recents = useRecentOf(kind);
  const { projectsById } = useProjects();
  const projectIds = enabled ? [...new Set(recents.flatMap((e) => (e.projectId === null ? [] : [e.projectId])))] : NO_IDS;
  const worktreesOf = useWorktreesOf(projectIds);
  if (!enabled) return [];
  const isUser = (id: number) => {
    const project = projectsById.get(id);
    return project !== undefined && isUserProject(project);
  };
  return openableRecents(recents, { isUserProject: isUser, worktreesOf });
}

/** 作業場所のチップ（節の見出しの「探している作業場所」と、最近開いたものの行の「開いた作業場所」。チャットの行と同じ形） */
export function PlaceChip({ projectId, worktree }: { projectId: number; worktree: string | null }) {
  return <WorktreeChip chat={{ project_id: projectId, worktree_path: worktree, branch: null }} />;
}
