// chatList ⇄ tasks の登録先 chatTaskSources: タスク別のまとまりに出すタスクの一覧と、タスクのまとまりへ落としたチャットをつなぐ・外す操作
// （タスクは上の機能なので、tasks が contributes.ts で 1 つだけ登録する。登録がなければチャットのないタスクは出さず、落としても何もしない）
import type { Chat } from "@shared/chat/types";
import { definePoint } from "@/foundation/ui/points";
import type { BucketHead, BucketTask } from "./buckets";
import type { TaskDropPlan } from "./dropPlan";

/** チャットを落としたタスクのまとまり（task が null はタスクなし = 外す） */
export interface TaskDropTarget {
  projectId: number;
  task: Pick<BucketTask, "number" | "name"> | null;
}

/** まとまりのつなぐ先（タスクのまとまりはそのタスク、タスクなしは外す = task が null）。ほかのまとまり・プロジェクトのないまとまりは落とし先にしない（undefined） */
export function taskDropTargetOf(head: BucketHead): TaskDropTarget | undefined {
  if (head.projectId === undefined) return undefined;
  if (head.kind === "task" && head.task) return { projectId: head.projectId, task: head.task };
  return head.kind === "untasked" ? { projectId: head.projectId, task: null } : undefined;
}

export interface ChatTaskSource {
  /** 渡したプロジェクトのタスクの一覧を引く関数（読み込み中・読めなければ undefined）。渡したプロジェクトの一覧が変わったときだけ新しい関数を返す */
  useTasksOf(projectIds: readonly number[]): (projectId: number) => readonly BucketTask[] | undefined;
  /**
   * タスクのまとまりへ落としたチャットをつなぐ・外す（planTaskDrop の結果。つなぎ替えは確かめてから、失敗はまとめて知らせる）。
   * つなげた（外せた）チャットを返す（つなぎ替えの確かめでやめた・1 件もつなげなかったら空）。ボードのレーンの中の列は、返したものだけグループを移す
   */
  drop(plan: TaskDropPlan<Chat>, target: TaskDropTarget): Promise<readonly Chat[]>;
}

export const chatTaskSources = definePoint<ChatTaskSource>("chatTaskSources", { key: () => "tasks" });

const noTasks = (): undefined => undefined;
const NO_SOURCE: ChatTaskSource = { useTasksOf: () => noTasks, drop: (plan) => Promise.resolve([...plan.link, ...plan.unlink]) };

/** 登録された実装（登録は描く前に済んでいて、あとで変わらない。hook の名前にしない理由は files の filesGit.ts の filesGitImpl） */
const sourceImpl = (): ChatTaskSource => chatTaskSources.items()[0] ?? NO_SOURCE;

/** 渡したプロジェクトのタスクの一覧を引く関数（useBucketContext が、タスクで分けるときに読む） */
export function useTasksOf(projectIds: readonly number[]): (projectId: number) => readonly BucketTask[] | undefined {
  return sourceImpl().useTasksOf(projectIds);
}

/** タスクのまとまり（タスクなしは外す）へ落としたチャットをつなぐ・外す（サイドバーの見出し・ボードのレーン・タブのまとまりで同じ）。できたチャットを返す */
export const dropChatsOnTask = (plan: TaskDropPlan<Chat>, target: TaskDropTarget): Promise<readonly Chat[]> => sourceImpl().drop(plan, target);
