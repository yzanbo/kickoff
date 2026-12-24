// 片付けの計画（何が残っているか）を集める: つないだチャットの様子と、残っているワークツリー・ブランチ（失うもの・ほかに使っているチャット・一緒に消せるもの）
import type { Chat } from "@shared/chat/types";
import { chatName } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { ClosingItem, ClosingPlan, OtherTask } from "@shared/tasks/closing";
import { taskNameOf } from "@shared/tasks/names";
import type { ChatRunner } from "@/features/chat/core/index";
import { readDrift } from "@/features/tasks/core/branches/reads";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import { createLeftovers, type LeftoverDeps, type Leftovers } from "./leftovers";
import type { Leftover } from "./leftoversModel";
import { branchTarget, type AlsoDeleting, type TaskWorktreesSource } from "./source";

export interface ClosingPlanDeps extends LeftoverDeps {
  runner: Pick<ChatRunner, "isBusy" | "waitsToResume">;
  /** まだつないでいなければ null（ワークツリーは「ない」として動く） */
  worktrees(): TaskWorktreesSource | null;
}

export interface ClosingPlans {
  /**
   * 計画。also = まとめて除いて数えるもの（一緒に消すと選んだブランチと、GitHub の答えから分かったもの。選ぶ前は空で、1 つごとに自分のブランチだけを除いて数える）
   */
  planOf(project: Project, task: TaskRow, also: AlsoDeleting): Promise<ClosingPlan>;
  /** 残っているものだけを選び直す（押したあとの確かめで、計画と同じ決まりを通す） */
  leftoversOf: Leftovers["of"];
}

export function createClosingPlans(d: ClosingPlanDeps): ClosingPlans {
  const leftovers = createLeftovers(d);
  const otherTask = (task: TaskRow, other: TaskRow): OtherTask => ({
    number: other.number,
    name: taskNameOf(other.folder),
    project: other.project_id === task.project_id ? null : (d.projectOf(other.project_id)?.name ?? null),
  });

  /** このタスクにつないでいない、同じワークツリーを使うチャット（linked = つないだチャット） */
  const othersOf = (users: readonly Chat[], linked: ReadonlySet<number>, task: TaskRow): { rows: Map<number, TaskRow>; chats: number; waiting: number } => {
    const others = users.filter((c) => !linked.has(c.id));
    const rows = new Map(others.flatMap((c) => {
      const found = d.chats.linkOf(c)?.task;
      return found && found.id !== task.id ? [[found.id, found] as const] : [];
    }));
    return { rows, chats: others.length, waiting: others.filter((c) => d.runner.waitsToResume(c.id)).length };
  };

  const itemOf = async (project: Project, task: TaskRow, source: TaskWorktreesSource, list: GitWorktree[], left: Leftover, also: AlsoDeleting): Promise<ClosingItem> => {
    if (left.kind === "remote_branch") {
      const others = await leftovers.alsoIn(project, task, left.target.branch, left.record.remote_repo);
      return { kind: "remote_branch", ...left.target, also_in: others.map((t) => otherTask(task, t)) };
    }
    const branch = left.kind === "branch" ? left.branch : left.worktree.branch;
    const loss = await source.lossOf(project, left.kind === "branch" ? branchTarget(left.branch) : left.worktree, also);
    const recorded = branch === null ? [] : await leftovers.alsoIn(project, task, branch);
    const moving_from = branch === null ? null : await source.movingFrom(project, branch);
    const drift = left.kind === "worktree" && !left.used_before ? "same" : await readDrift(project.repo_path, left.record?.tip ?? null, loss.tip);
    if (left.kind === "branch") return { kind: "branch", branch: left.branch, loss, moving_from, drift, also_in: recorded.map((t) => otherTask(task, t)) };
    const { worktree } = left;
    const folder = await source.folderOf(project, worktree);
    // ここから待ちを挟まない（チャットの様子は、git を待ったあとのいまのものにする）
    const users = source.usersOf(worktree, list);
    const extras = source.extrasOf(worktree);
    const { rows, ...others } = othersOf(users, new Set(d.chats.chatsOf(project, task).map((c) => c.id)), task);
    return {
      kind: "worktree",
      path: worktree.path,
      branch: worktree.branch,
      ...folder,
      used_before: left.used_before,
      drift,
      also_in: recorded.filter((t) => !rows.has(t.id)).map((t) => otherTask(task, t)),
      locked: worktree.locked,
      working: users.some((c) => d.runner.isBusy(c.id)),
      users: users.map((c) => c.id),
      loss,
      moving_from,
      others: { tasks: [...rows.values()].map((t) => otherTask(task, t)), ...others },
      extras: folder.folder === "replaced" ? { ...extras, terminals: [] } : extras,
    };
  };

  return {
    leftoversOf: leftovers.of,
    async planOf(project, task, also) {
      const source = d.worktrees();
      const items: ClosingItem[] = [];
      if (source && leftovers.mayRemain(project, task)) {
        const list = await source.list(project);
        for (const left of await leftovers.of(project, task, source, list)) items.push(await itemOf(project, task, source, list, left, also));
      }
      const chats = d.chats.chatsOf(project, task);
      return {
        chats: chats.filter((c) => c.archived_at === null).length,
        pinned: chats.filter((c) => c.archived_at === null && c.pinned).length,
        working: chats.filter((c) => d.runner.isBusy(c.id)).map((c) => ({ id: c.id, name: chatName(c, "ui") })),
        waiting: chats.filter((c) => d.runner.waitsToResume(c.id)).length,
        items,
      };
    },
  };
}
