// 使用容量に出すワークツリーを集める。同じリポジトリを何人かのプロジェクトが使っていても、フォルダごとに 1 つにまとめる
import { existsSync, lstatSync } from "node:fs";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { hasGitWorkplace, type ProjectStore } from "@/features/projects/core/index";
import { limiter } from "@/foundation/core/system/limiter";
import { realPathLoose } from "@/foundation/core/system/paths";
import { cutOffLocks } from "@/foundation/core/workplace/cutOff";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";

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
  /** 作る・消す途中の印（止まって残ったものにも付いている） */
  cut: "adding" | "removing" | null;
  /** 消しかけで .git がもうない（戻せないので、残りのフォルダごと消すしかない） */
  leftover: boolean;
}

/** 同時に git を流すプロジェクトの数 */
const PARALLEL = 4;

/** ワークツリーの .git（ふつうはファイル。フォルダなら、同じ場所が別のリポジトリに替わっている） */
function dotGitOf(root: string): "file" | "none" | "other" {
  const stat = lstatSync(path.join(root, ".git"), { throwIfNoEntry: false });
  return stat ? (stat.isFile() ? "file" : "other") : "none";
}

/**
 * Git が答えないプロジェクト（フォルダが消えているなど）は飛ばす。フォルダのなくなった記録と、同じ場所が別のものに替わった記録は、
 * ワークツリーの中身がないので出さない（ディスクが外れているものと、消しかけで残ったものは出す）
 */
export async function worktreePlaces(projects: Pick<ProjectStore, "list" | "trashed">): Promise<WorktreePlace[]> {
  const run = limiter(PARALLEL);
  const trashed = projects.trashed();
  const all = [...projects.list(), ...trashed];
  const read = async (p: Project) => ((await hasGitWorkplace(p)) ? { list: await listWorktrees(p.repo_path), cuts: await cutOffLocks(p.repo_path) } : null);
  const repos = await Promise.all(all.map((p) => run(() => read(p)).catch(() => null)));
  const found = new Map<string, WorktreePlace>();
  for (const [i, project] of all.entries()) {
    const inTrash = i >= all.length - trashed.length;
    const { list = [], cuts } = repos[i] ?? {};
    for (const worktree of list) {
      if (worktree.main) continue;
      const { root } = worktree;
      const key = realPathLoose(root);
      const known = found.get(key);
      if (known && !inTrash) known.projects.push(project);
      if (known) continue;
      const cut = cuts?.get(root) ?? null;
      const missingVolume = existsSync(root) ? null : await missingVolumeOf(root);
      const dotGit = missingVolume === null ? dotGitOf(root) : "file";
      const leftover = cut === "removing" && dotGit === "none" && existsSync(root);
      if (dotGit === "file" || leftover) found.set(key, { worktree, list, projects: [project], trashed: inTrash, missingVolume, cut, leftover });
    }
  }
  return [...found.values()];
}

/** 画面に出す名前 */
export const nameOf = ({ branch, root }: Pick<GitWorktree, "branch" | "root">): string => branch ?? `${path.basename(root)}（ブランチなし）`;
