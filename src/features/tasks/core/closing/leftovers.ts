// 残ったものを選ぶ材料を集めて leftoversModel に通す（手元の Git と DB を読むだけで、通信も書き込みもしない）
import fs from "node:fs/promises";
import path from "node:path";
import { isClosedState } from "@shared/chat/chatTask";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { gitHubRepoKey, sameRepo } from "@/features/tasks/core/branches/reads";
import type { TaskChats } from "@/features/tasks/core/chats";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import type { TaskService } from "@/features/tasks/core/service";
import { defaultBranchNames } from "@/foundation/core/workplace/defaultBranch";
import { git } from "@/foundation/core/workplace/git";
import { gitCommonDir, knownCommits, readRemotes } from "@/foundation/core/workplace/reads";
import { leftoversOf, type Leftover } from "./leftoversModel";
import type { TaskWorktreesSource } from "./source";

export interface LeftoverDeps {
  service: Pick<TaskService, "tasks" | "branches">;
  chats: Pick<TaskChats, "chatsOf" | "linkOf">;
  projectOf(id: number): Project | undefined;
}

const HEADS = "refs/heads/";

const localBranches = async (repo: string): Promise<Set<string>> => new Set((await git(repo).lines(["for-each-ref", "--format=%(refname)", HEADS])).map((ref) => ref.slice(HEADS.length)));

/** どこかの作業場所でリベース・bisect の途中のブランチ（一覧では「外れている」と出るが、git は使用中として消すのを断る） */
async function occupiedBranches(repo: string): Promise<string[]> {
  const common = await gitCommonDir(repo);
  const worktrees = path.join(common, "worktrees");
  const admins = [common, ...(await fs.readdir(worktrees).catch((): string[] => [])).map((name) => path.join(worktrees, name))];
  const read = async (names: string[]): Promise<string[]> =>
    (await Promise.all(admins.flatMap((dir) => names.map((name) => fs.readFile(path.join(dir, name), "utf8").catch(() => ""))))).flatMap((text) => text.split("\n")).filter(Boolean);
  // update-refs は、rebase --update-refs で一緒に動かすブランチと、その前後のコミットが 1 行ずつ並ぶ
  const [rebasing, bisecting] = await Promise.all([read(["rebase-merge/head-name", "rebase-apply/head-name", "rebase-merge/update-refs"]), read(["BISECT_START"])]);
  // BISECT_START は refs/heads/ のない名前（外れた所から始めたら、コミットの番号）
  return [...rebasing.flatMap((ref) => (ref.startsWith(HEADS) ? [ref.slice(HEADS.length)] : [])), ...bisecting];
}

export type Leftovers = ReturnType<typeof createLeftovers>;

export function createLeftovers(d: LeftoverDeps) {
  const { tasks, branches } = d.service;
  const linkedPaths = (project: Project, task: TaskRow) => new Set(d.chats.chatsOf(project, task).map((c) => c.worktree_path));

  /** ほかの終わっていないタスクのチャットが、いま使っているワークツリーのブランチ */
  const usedByOthers = (task: TaskRow, source: TaskWorktreesSource, list: GitWorktree[]): string[] =>
    list.flatMap((w) => {
      if (w.main || w.branch === null) return [];
      const others = source.usersOf(w, list).some((c) => {
        const linked = d.chats.linkOf(c)?.task;
        return linked !== undefined && linked.id !== task.id && !isClosedState(linked.state);
      });
      return others ? [w.branch] : [];
    });

  return {
    /** ワークツリーの一覧を読む要があるか（ワークツリーを使うチャットも記録もないタスクでは、Git を呼ばない） */
    mayRemain: (project: Project, task: TaskRow): boolean => [...linkedPaths(project, task)].some((p) => p !== null) || branches.list(task.id).length > 0,

    /** 残っているもの（list = いまのワークツリー。Git の作業場所を持たないプロジェクトなら空で、何も残っていない） */
    async of(project: Project, task: TaskRow, source: TaskWorktreesSource, worktrees: GitWorktree[]): Promise<Leftover[]> {
      // ワークツリーを本体として登録したプロジェクトのフォルダは、git の本体と同じに扱う（消せないので出さない）
      const list = await Promise.all(worktrees.map(async (w) => (!w.main && (await source.holdsProject(project, w)) ? { ...w, main: true } : w)));
      const records = branches.list(task.id);
      const none: ReadonlySet<string> = new Set();
      if (records.length === 0 || list.length === 0) return leftoversOf({ records, worktrees: list, linkedPaths: linkedPaths(project, task), locals: none, hidden: none, foreign: none, remotes: new Map() });
      const repo = project.repo_path;
      const tips = records.flatMap((r) => r.tip ?? []);
      const [locals, defaults, occupied, known, remotes] = await Promise.all([localBranches(repo), defaultBranchNames(repo), occupiedBranches(repo), knownCommits(repo, tips), readRemotes(repo)]);
      // チャットの様子は、git を待ったあとのいまのものにする
      const hidden = new Set([...defaults, ...occupied, ...usedByOthers(task, source, list)]);
      const foreign = new Set(records.flatMap((r) => (r.tip !== null && !known.has(r.tip) ? [r.name] : [])));
      return leftoversOf({ records, worktrees: list, linkedPaths: linkedPaths(project, task), locals, hidden, foreign, remotes: new Map(remotes.map((r) => [r.name, gitHubRepoKey(r.url)])) });
    },

    /**
     * そのブランチの記録がある、ほかの終わっていないタスク（同じリポジトリを使うほかのプロジェクトのものも）。remoteRepo = GitHub 側だけに残ったものなら、
     * そのリポジトリ（記録した先のコミットは、手元からもうなくなっていることがあるので、リポジトリでも見分ける）
     */
    async alsoIn(project: Project, task: TaskRow, branch: string, remoteRepo: string | null = null): Promise<TaskRow[]> {
      const repo = project.repo_path;
      const found: TaskRow[] = [];
      for (const { task_id, tip, remote_repo } of branches.named(branch)) {
        const other = task_id === task.id ? undefined : tasks.byId(task_id);
        const owner = other && !isClosedState(other.state) ? d.projectOf(other.project_id) : undefined;
        if (!other || !owner || (owner.id !== project.id && !(await sameRepo(owner.repo_path, repo)))) continue;
        if (tip === null || (remoteRepo !== null && remote_repo === remoteRepo) || (await knownCommits(repo, [tip])).has(tip)) found.push(other);
      }
      return found;
    },
  };
}
