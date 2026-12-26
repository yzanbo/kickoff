// 使用容量に出すワークツリーを集める。同じリポジトリを何人かのプロジェクトが使っていても、フォルダごとに 1 つにまとめる
import { lstatSync } from "node:fs";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { hasGitWorkplace, type ProjectStore } from "@/features/projects/core/index";
import { limiter } from "@/foundation/core/system/limiter";
import { holderFinder, realPathLoose } from "@/foundation/core/system/paths";
import { cutOffLocks } from "@/foundation/core/workplace/cutOff";
import { folderStateOf, missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";

export interface WorktreePlace {
  worktree: GitWorktree;
  /** 同じリポジトリの作業場所（本体が先） */
  list: GitWorktree[];
  /** 同じリポジトリを使っているプロジェクト（アーカイブしたものも。ゴミ箱のものは、ほかにないときだけ） */
  projects: Project[];
  /** 使っているプロジェクトごとの作業場所（ゴミ箱のものも。リポジトリの中のフォルダを開いているプロジェクトでは、一番上と違う） */
  uses: { projectId: number; path: string }[];
  /** ゴミ箱のプロジェクトだけが使っている（消す前の守りが見ないので、大きさだけを出す） */
  trashed: boolean;
  /** この中を本体のフォルダにしている、ゴミ箱のプロジェクトの名前（消すと、プロジェクトを戻しても使えない） */
  trashedHome: string | null;
  /** フォルダを調べられない理由（権限がない・本体とのつながりが切れているなど） */
  unreadable: string | null;
  /** 外れている外付けのディスクの名前 */
  missingVolume: string | null;
  /** 作る・消す途中の印（止まって残ったものにも付いている） */
  cut: "adding" | "removing" | null;
  /** 消しかけで .git がもうない（戻せないので、残りのフォルダごと消すしかない） */
  leftover: boolean;
}

/** 同時に git を流すプロジェクトの数 */
const PARALLEL = 4;

/** 消しかけで .git がもうないか（ロックが付いたまま、フォルダだけが残っている） */
const isLeftover = (root: string, cut: WorktreePlace["cut"]): boolean => cut === "removing" && !lstatSync(path.join(root, ".git"), { throwIfNoEntry: false });

type Seen = Pick<WorktreePlace, "missingVolume" | "leftover" | "unreadable">;

/** いまのフォルダの様子（ワークツリーの中身がなければ null）。調べられないもの（権限など）は、ないものとせずに理由を付けて出す */
async function seenAt(repo: string, root: string, cut: WorktreePlace["cut"]): Promise<Seen | null> {
  try {
    const state = await folderStateOf(repo, root);
    if (state === "present") return { missingVolume: null, leftover: false, unreadable: null };
    if (state === "replaced") return isLeftover(root, cut) ? { missingVolume: null, leftover: true, unreadable: null } : null;
    const missingVolume = await missingVolumeOf(root);
    return missingVolume === null ? null : { missingVolume, leftover: false, unreadable: null };
  } catch (e) {
    return { missingVolume: null, leftover: false, unreadable: errorMessage(e) };
  }
}

export interface WorktreePlaces {
  places: WorktreePlace[];
  /** Git が答えなかったプロジェクト（フォルダが消えている・Git でないものは除く。この分のワークツリーは、ないとは限らない） */
  unanswered: Project[];
}

/**
 * フォルダのなくなった記録と、同じ場所が別のもの（ほかのリポジトリのワークツリーも）に替わった記録は、ワークツリーの中身がないので出さない
 * （ディスクが外れているものと、消しかけで残ったものは出す）
 */
export async function readWorktreePlaces(projects: Pick<ProjectStore, "list" | "trashed">): Promise<WorktreePlaces> {
  const run = limiter(PARALLEL);
  const trashed = projects.trashed();
  const all = [...projects.list(), ...trashed];
  const read = async (p: Project) => ((await hasGitWorkplace(p)) ? { list: await listWorktrees(p.repo_path), cuts: await cutOffLocks(p.repo_path) } : null);
  const unanswered: Project[] = [];
  const repos = await Promise.all(all.map((p) => run(() => read(p)).catch(() => void unanswered.push(p))));
  const found = new Map<string, WorktreePlace | null>();
  for (const [i, project] of all.entries()) {
    const inTrash = i >= all.length - trashed.length;
    const { list = [], cuts } = repos[i] ?? {};
    for (const worktree of list) {
      if (worktree.main) continue;
      const { root } = worktree;
      const key = realPathLoose(root);
      const known = found.get(key);
      const use = { projectId: project.id, path: worktree.path };
      if (known) {
        known.uses.push(use);
        if (!inTrash) known.projects.push(project);
      }
      if (known !== undefined) continue;
      const cut = cuts?.get(root) ?? null;
      const seen = await seenAt(project.repo_path, root, cut);
      const trashedHome = trashed.find((p) => holderFinder([root])(p.repo_path) !== null)?.name ?? null;
      found.set(key, seen && { worktree, list, projects: [project], uses: [use], trashed: inTrash, trashedHome, cut, ...seen });
    }
  }
  return { places: [...found.values()].filter((p) => p !== null), unanswered };
}

export const worktreePlaces = async (projects: Pick<ProjectStore, "list" | "trashed">): Promise<WorktreePlace[]> => (await readWorktreePlaces(projects)).places;

/** 画面に出す名前 */
export const nameOf = ({ branch, root }: Pick<GitWorktree, "branch" | "root">): string => branch ?? `${path.basename(root)}（ブランチなし）`;
