// 全部のプロジェクトのワークツリーの一覧。ワークツリーの中（無視しているフォルダなど）に、別のプロジェクトのワークツリーがあることがあるので、フォルダごと動かす前にも見る
import type { GitWorktree } from "@shared/foundation/workplace";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { limiter } from "@/foundation/core/system/limiter";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { askGitWorkTree } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";

/** 同時に git を流すプロジェクトの数 */
const PARALLEL = 4;

/** 一覧を読めなかったプロジェクト（ワークツリーは、ないとは限らない）。volume = 外れているディスクの名前（つながっているのに Git が答えなければ null） */
export interface UnansweredProject {
  project: Project;
  volume: string | null;
}

export interface RepoLists {
  /** Git のプロジェクトごとの作業場所（本体が先。同じリポジトリのプロジェクトの分も、そのまま並ぶ） */
  lists: { project: Project; list: GitWorktree[] }[];
  unanswered: UnansweredProject[];
}

/** ゴミ箱のプロジェクトの分も読む（後ろに並ぶ）。Git でないものは入れない */
export async function readRepoLists(projects: Pick<ProjectStore, "list" | "trashed">): Promise<RepoLists> {
  const run = limiter(PARALLEL);
  const all = [...projects.list(), ...projects.trashed()].filter((p) => !isCommonProject(p));
  const read = async (project: Project): Promise<{ list: GitWorktree[] } | { volume: string | null } | null> => {
    const list = await listWorktrees(project.repo_path).catch(() => null);
    if (list) return { list };
    const volume = await missingVolumeOf(project.repo_path);
    return volume === null && (await askGitWorkTree(project.repo_path)) === false ? null : { volume };
  };
  const answers = await Promise.all(all.map((project) => run(async () => ({ project, answer: await read(project) }))));
  return {
    lists: answers.flatMap(({ project, answer }) => (answer && "list" in answer ? [{ project, list: answer.list }] : [])),
    unanswered: answers.flatMap(({ project, answer }) => (answer && "volume" in answer ? [{ project, volume: answer.volume }] : [])),
  };
}

/** 全部のプロジェクトの作業場所。読めなかったプロジェクトの分は飛ばす（1 つ壊れているだけで、どれも消せなくしない） */
export const worktreesOfAll = async (projects: Pick<ProjectStore, "list" | "trashed">): Promise<GitWorktree[]> => (await readRepoLists(projects)).lists.flatMap((r) => r.list);
