// 使用容量に出すワークツリーを集める。同じリポジトリを何人かのプロジェクトが使っていても、フォルダごとに 1 つにまとめる
import { lstatSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { nestedFinder } from "@/features/worktrees/core/placement";
import { readRepoLists, type UnansweredProject } from "@/features/worktrees/core/repoLists";
import { limiter } from "@/foundation/core/system/limiter";
import { holderFinder, realPathLoose } from "@/foundation/core/system/paths";
import { cutOffLocks } from "@/foundation/core/workplace/cutOff";
import { folderStateOf, missingVolumeOf } from "@/foundation/core/workplace/folderState";

export interface WorktreePlace {
  worktree: GitWorktree;
  /** 同じリポジトリの作業場所（本体が先） */
  list: GitWorktree[];
  /** この中にある、ほかの作業場所（別のリポジトリのものも。一緒に動くので、先に消さないと消せない） */
  inner: GitWorktree[];
  /** 同じリポジトリを使っているプロジェクト（アーカイブしたものも。ゴミ箱のものは、ほかにないときだけ） */
  projects: Project[];
  /** 使っているプロジェクトごとの作業場所（ゴミ箱のものも。リポジトリの中のフォルダを開いているプロジェクトでは、一番上と違う） */
  uses: { projectId: number; path: string }[];
  /** ゴミ箱のプロジェクトだけが使っている（消す前の守りが見ないので、大きさだけを出す） */
  trashed: boolean;
  /** この中を本体のフォルダにしている、ゴミ箱のプロジェクトの名前（消すと、プロジェクトを戻しても使えない） */
  trashedHome: string | null;
  /** フォルダを調べられない理由（権限がない・本体とのつながりが切れている・リンクに替わっているなど） */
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
    if (state === "present") {
      // 消すとリンクだけが消え、行き先の中身は残る
      const target = await fs.readlink(root).catch(() => null);
      return { missingVolume: null, leftover: false, unreadable: target === null ? null : `フォルダがリンクに替わっているので消せません（中身は ${path.resolve(path.dirname(root), target)}）` };
    }
    if (state === "replaced") return isLeftover(root, cut) ? { missingVolume: null, leftover: true, unreadable: null } : null;
    const missingVolume = await missingVolumeOf(root);
    return missingVolume === null ? null : { missingVolume, leftover: false, unreadable: null };
  } catch (e) {
    return { missingVolume: null, leftover: false, unreadable: errorMessage(e) };
  }
}

export interface WorktreePlaces {
  places: WorktreePlace[];
  unanswered: UnansweredProject[];
  /** 読めたプロジェクトの、全部の作業場所（本体も） */
  worktrees: GitWorktree[];
}

/**
 * フォルダのなくなった記録と、同じ場所が別のもの（ほかのリポジトリのワークツリーも）に替わった記録は、ワークツリーの中身がないので出さない
 * （ディスクが外れているものと、消しかけで残ったものは出す）。only = この一番上のものと、その中のものだけを調べる（1 つ消すたびに全部を調べると、数が多いとき遅い）
 */
export async function readWorktreePlaces(projects: Pick<ProjectStore, "list" | "trashed">, only?: string): Promise<WorktreePlaces> {
  const trashed = projects.trashed();
  const { lists, unanswered } = await readRepoLists(projects);
  const worktrees = lists.flatMap((r) => r.list);
  const innerOf = nestedFinder(worktrees);
  const wanted = only === undefined ? null : new Set([only, ...innerOf(only).map((w) => w.root)]);
  const run = limiter(PARALLEL);
  const repos = await Promise.all(
    lists.map(async ({ project, list }) => {
      const shown = list.filter((w) => !w.main && (wanted === null || wanted.has(w.root)));
      const cuts = shown.length === 0 ? new Map<string, "adding" | "removing">() : await run(() => cutOffLocks(project.repo_path)).catch(() => null);
      if (cuts === null) unanswered.push({ project, volume: null });
      return { project, list, shown: cuts === null ? [] : shown, cuts };
    }),
  );
  const found = new Map<string, WorktreePlace>();
  for (const { project, list, shown, cuts } of repos) {
    const inTrash = trashed.some((p) => p.id === project.id);
    for (const worktree of shown) {
      const { root } = worktree;
      const key = realPathLoose(root);
      const known = found.get(key);
      const use = { projectId: project.id, path: worktree.path };
      if (known) {
        // 別のリポジトリに同じ場所の古い記録が残っていることがある。そのプロジェクトは、このワークツリーを使っていない
        if (known.list[0]?.root !== list[0]?.root) continue;
        known.uses.push(use);
        if (!inTrash) known.projects.push(project);
        continue;
      }
      const cut = cuts?.get(root) ?? null;
      const seen = await seenAt(project.repo_path, root, cut);
      if (!seen) continue;
      const trashedHome = trashed.find((p) => holderFinder([root])(p.repo_path) !== null)?.name ?? null;
      found.set(key, { worktree, list, inner: innerOf(root), projects: [project], uses: [use], trashed: inTrash, trashedHome, cut, ...seen });
    }
  }
  return { places: [...found.values()], unanswered, worktrees };
}

/** 画面に出す名前 */
export const nameOf = ({ branch, root }: Pick<GitWorktree, "branch" | "root">): string => branch ?? `${path.basename(root)}（ブランチなし）`;
