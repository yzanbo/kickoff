// 使用容量に出すワークツリーを集める。同じリポジトリを何人かのプロジェクトが使っていても、フォルダごとに 1 つにまとめる
import { existsSync } from "node:fs";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { hasGitWorkplace, type ProjectStore } from "@/features/projects/core/index";
import { limiter } from "@/foundation/core/system/limiter";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { listWorktrees, worktreesDirOf } from "@/foundation/core/workplace/worktrees";

export interface WorktreePlace {
  worktree: GitWorktree;
  /** 同じリポジトリの作業場所（本体が先） */
  list: GitWorktree[];
  /** 同じリポジトリを使っているプロジェクト（アーカイブしたものも。ゴミ箱のものは、ほかにないときだけ） */
  projects: Project[];
  /** ゴミ箱のプロジェクトだけが使っている（消す前の守りが見ないので、大きさだけを出す） */
  trashed: boolean;
  /** 外れている外付けのディスクの名前 */
  missingVolume: string | null;
}

/** 同時に git を流すプロジェクトの数 */
const PARALLEL = 4;

/** Git が答えないプロジェクト（フォルダが消えているなど）は飛ばす。フォルダのなくなった記録は、測るものがないので出さない（ディスクが外れているものは出す） */
export async function worktreePlaces(projects: Pick<ProjectStore, "list" | "trashed">): Promise<WorktreePlace[]> {
  const run = limiter(PARALLEL);
  const trashed = projects.trashed();
  const all = [...projects.list(), ...trashed];
  const lists = await Promise.all(all.map((p) => run(async () => ((await hasGitWorkplace(p)) ? listWorktrees(p.repo_path) : [])).catch((): GitWorktree[] => [])));
  const found = new Map<string, WorktreePlace>();
  for (const [i, project] of all.entries()) {
    const inTrash = i >= all.length - trashed.length;
    for (const worktree of lists[i]) {
      if (worktree.main) continue;
      const key = realPathLoose(worktree.root);
      const known = found.get(key);
      if (known && !inTrash) known.projects.push(project);
      if (known) continue;
      const missingVolume = existsSync(worktree.root) ? null : await missingVolumeOf(worktree.root);
      if (missingVolume !== null || existsSync(worktree.root)) found.set(key, { worktree, list: lists[i], projects: [project], trashed: inTrash, missingVolume });
    }
  }
  return [...found.values()];
}

/** AI のサブエージェントのワークツリー（Claude Code が、作業場所の中のここに作る） */
export const isSubagentWorktree = (root: string): boolean => root.includes(`${path.sep}.claude${path.sep}worktrees${path.sep}`);

/** Kickoff（とそのサブエージェント）が作る場所にあるか。ほかは、ターミナルやほかのアプリで作ったもの */
export const isMadeHere = ({ worktree, list }: Pick<WorktreePlace, "worktree" | "list">): boolean =>
  isSubagentWorktree(worktree.root) || list.some((w) => w.main && isInside(realPathLoose(worktreesDirOf(w.root)), realPathLoose(worktree.root)));
