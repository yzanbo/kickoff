// 片付けの計画（何が残っているか）を集める: つないだチャットの様子と、そのチャットがいま使っているワークツリー（失うもの・ほかに使っているチャット・一緒に消せるもの）
import type { Chat } from "@shared/chat/types";
import { chatName } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { ClosingItem, ClosingPlan } from "@shared/tasks/closing";
import { taskNameOf } from "@shared/tasks/names";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { ChatRunner, WorkplaceHold } from "@/features/chat/core/index";
import type { TaskChats } from "@/features/tasks/core/chats";
import type { TaskRow } from "@/features/tasks/core/db/tasks";

/** 一緒に消すブランチ（まとめて除いて数える） */
interface AlsoDeleting {
  branches: readonly string[];
  remotes: readonly string[];
}

/** ワークツリーを調べる・消す関数（worktrees の WorktreeRemoval。組み立てが両方を作ったときだけつなぐ = タスクだけのテストで Docker やターミナルを作らない） */
export interface TaskWorktreesSource {
  list(project: Project): Promise<GitWorktree[]>;
  usersOf(worktree: GitWorktree, list: GitWorktree[]): Chat[];
  lossOf(project: Project, worktree: GitWorktree, also: AlsoDeleting): Promise<WorktreeLoss>;
  extrasOf(worktree: GitWorktree): ClosingItem["extras"];
  remove(
    project: Project,
    worktree: GitWorktree,
    opts: { force: boolean; deleteBranch: boolean; downVolumes: boolean; dropDbConnections: boolean; closeTerminals: boolean; windowId: string | null; hold: WorkplaceHold },
  ): Promise<{ failedMoves: { chatId: number; reason: string }[] }>;
}

export interface ClosingPlanDeps {
  chats: Pick<TaskChats, "chatsOf" | "linkOf">;
  runner: Pick<ChatRunner, "isBusy" | "waitsToResume">;
  /** まだつないでいなければ null（ワークツリーは「ない」として動く） */
  worktrees(): TaskWorktreesSource | null;
  projectName(id: number): string | null;
}

export type ClosingPlans = ReturnType<typeof createClosingPlans>;

export function createClosingPlans(d: ClosingPlanDeps) {
  /** このタスクにつないでいない、同じワークツリーを使うチャットの様子 */
  const othersOf = (task: TaskRow, users: readonly Chat[], linked: ReadonlySet<number>): ClosingItem["others"] => {
    const others = users.filter((c) => !linked.has(c.id));
    const tasks = new Map(others.flatMap((c) => {
      const found = d.chats.linkOf(c)?.task;
      return found && found.id !== task.id ? [[found.id, found] as const] : [];
    }));
    return {
      tasks: [...tasks.values()].map((t) => ({ number: t.number, name: taskNameOf(t.folder), project: t.project_id === task.project_id ? null : d.projectName(t.project_id) })),
      chats: others.length,
      waiting: others.filter((c) => d.runner.waitsToResume(c.id)).length,
    };
  };

  return {
    /**
     * 計画。also = 一緒に消すと選んだブランチ（まとめて除いて数える。選ぶ前は空で、ワークツリーごとに自分のブランチだけを除いて数える）。
     * フォルダがもうないワークツリーは出さない
     */
    async planOf(project: Project, task: TaskRow, also: readonly string[] = []): Promise<ClosingPlan> {
      const source = d.worktrees();
      const list = d.chats.chatsOf(project, task).some((c) => c.worktree_path !== null) && source ? await source.list(project) : [];
      const items: ClosingItem[] = [];
      const used = new Set(d.chats.chatsOf(project, task).map((c) => c.worktree_path));
      for (const worktree of list) {
        if (!source || worktree.main || worktree.prunable || !used.has(worktree.path)) continue;
        const loss = await source.lossOf(project, worktree, { branches: also, remotes: [] });
        const linked = new Set(d.chats.chatsOf(project, task).map((c) => c.id));
        const users = source.usersOf(worktree, list);
        const working = users.some((c) => d.runner.isBusy(c.id));
        items.push({ kind: "worktree", path: worktree.path, branch: worktree.branch, locked: worktree.locked, working, users: users.map((c) => c.id), loss, others: othersOf(task, users, linked), extras: source.extrasOf(worktree) });
      }
      // チャットの様子は、git を待ったあとのいまのものにする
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
