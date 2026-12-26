// ワークツリーにつながるタスク（使用容量の一覧の分け方）: そこを使うチャットのタスクと、そのブランチを使った記録のあるタスク
import type { Chat } from "@shared/chat/types";
import { taskNameOf } from "@shared/tasks/names";
import type { TasksOfWorktree } from "@/features/worktrees/core/index";
import type { TaskRow } from "./db/tasks";

export function createWorktreeTasks(d: {
  linkOf(chat: Chat): { task: TaskRow } | null;
  /** その名前のブランチの記録（どのプロジェクトのタスクのものも） */
  named(branch: string): { task_id: number }[];
  byId(taskId: number): TaskRow | undefined;
}): TasksOfWorktree {
  return ({ branch, projectIds, chats }) => {
    const linked = chats.flatMap((chat) => d.linkOf(chat)?.task ?? []);
    // 同じ名前のブランチは、ほかのリポジトリにもある
    const recorded = branch === null ? [] : d.named(branch).flatMap(({ task_id }) => d.byId(task_id) ?? []).filter((t) => projectIds.has(t.project_id));
    return [...new Map([...linked, ...recorded].map((t) => [t.id, t])).values()].toSorted((a, b) => a.number - b.number).map(({ number, folder, state }) => ({ number, name: taskNameOf(folder), state }));
  };
}
