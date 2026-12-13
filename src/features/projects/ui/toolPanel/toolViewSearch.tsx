// ⌘K の画面の中のもの（ファイル・コミット・ブランチ・DB など）の持ち主が使う、ツールパネルと同じ決まり: 探す所（このウィンドウのプロジェクトの、
// ツールパネルの作業場所に付く画面がいま見ている作業場所。別ウィンドウは宣言した所）・最近開いたものとそのプロジェクトの組（まだ開けるもの）・
// 最近開いたものの行に添えるもの・作業場所のチップ（計算は ./toolViewSearchModel.ts）
import type { Project } from "@shared/projects/types";
import { isUserProject } from "@shared/projects/kinds";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { useWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { WorktreeChip } from "@/foundation/ui/workplace/WorktreeChip";
import { useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { useRecentOf, type PaletteItem } from "@/features/palette/ui";
import { ProjectMark } from "@/features/projects/ui/ProjectMark";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { NO_PROJECT_ID, useWindowProject, useWindowProjectId } from "./toolBarViews";
import { useAskedToolPanelWorktree } from "./toolPanelWorktreeAsk";
import { openableRecents, projectRecents, recentProjectIds, searchedWorktree, type ProjectRecent } from "./toolViewSearchModel";
import { useToolPanelWorktree } from "./useToolPanelWorktree";

/** 画面の中のものを探す所（プロジェクトと作業場所。本体の作業場所は null） */
export interface ToolPanelPlace {
  project: Project;
  worktree: string | null;
}

const NO_IDS: readonly number[] = [];

/**
 * 画面の中のものを探す所: ⌘K が探すプロジェクト（別ウィンドウはその中身の）と作業場所（決め方は searchedWorktree。ツールパネルを描かない別ウィンドウは、
 * ツールパネルを描くウィンドウに聞く。聞くのは探す節（enabled）だけで、節どうしは 1 回の答えを分ける）。プロジェクトがない・共通なら null
 * （共通には画面の中のものの画面がない）。聞いている間と、聞く別ウィンドウで enabled でない間も null
 */
export function useToolPanelPlace(enabled: boolean): ToolPanelPlace | null {
  const place = useWindowPlace();
  const projectId = useWindowProjectId();
  const project = useWindowProject();
  const [local] = useToolPanelWorktree(projectId ?? NO_PROJECT_ID);
  const popout = isPopoutWindow();
  const asked = useAskedToolPanelWorktree(projectId, enabled && popout && place?.worktree === undefined);
  const worktree = searchedWorktree({ popout, declared: place?.worktree, local, asked });
  if (!project || !isUserProject(project) || worktree === undefined) return null;
  return { project, worktree };
}

/** 最近開いたその種類のものと、そのプロジェクトの組（新しい順。もうないプロジェクトのものは除く） */
export function useProjectRecents(kind: string): ProjectRecent[] {
  const recents = useRecentOf(kind);
  const { projectsById } = useProjects();
  return projectRecents(recents, (id) => projectsById.get(id));
}

/** 最近開いたもののうち、その種類でまだ開けるもの（新しい順。enabled でない間はワークツリーの一覧を読まない） */
export function useToolViewRecents(kind: string, enabled: boolean): ProjectRecent[] {
  const recents = useProjectRecents(kind);
  const worktreesOf = useWorktreesOf(enabled ? recentProjectIds(recents) : NO_IDS);
  if (!enabled) return [];
  return openableRecents(recents, worktreesOf);
}

/**
 * 最近開いたものにだけ出す行に添えるもの（プロジェクトの印。worktree を渡すと、ワークツリーならそのチップ。
 * どのプロジェクト・作業場所で開き直すかが行で分かるように）
 */
export const recentRowParts = (project: Project, worktree: string | null = null): Pick<PaletteItem, "hintMark" | "chips"> => ({
  hintMark: <ProjectMark project={project} />,
  ...(worktree ? { chips: <PlaceChip projectId={project.id} worktree={worktree} /> } : {}),
});

/** 作業場所のチップ（節の見出しの「探している作業場所」と、最近開いたものの行の「開いた作業場所」。チャットの行と同じ形） */
export function PlaceChip({ projectId, worktree }: { projectId: number; worktree: string | null }) {
  return <WorktreeChip chat={{ project_id: projectId, worktree_path: worktree, branch: null }} />;
}
