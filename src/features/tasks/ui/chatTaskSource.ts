// tasks が chatList の登録先 chatTaskSources に渡すもの: タスク別のまとまりに出すタスクの一覧と、
// タスクのまとまり（サイドバーの見出し・ボードのレーン・タブのまとまり）へ落としたチャットをつなぐ・外す操作
import type { Chat } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { confirm } from "@/foundation/ui/kit/ask";
import { eachChat } from "@/features/chat/ui";
import type { ChatTaskSource, TaskDropPlan, TaskDropTarget } from "@/features/chatList/ui";
import { tasksApi } from "./api";
import { linkChatToTask, unlinkChatFromTask } from "./chatLinkActions";
import { relinkConfirm } from "./chatDropModel";
import { putTaskDetail, useTaskBoardsOf } from "./stores";

/** 渡したプロジェクトのタスクの一覧を引く関数（一覧の並び compareTasks のまま。読み込み中・読めなければ undefined） */
function useTaskListsOf(projectIds: readonly number[]): (projectId: number) => readonly TaskSummary[] | undefined {
  const boardOf = useTaskBoardsOf(projectIds);
  return (projectId) => boardOf(projectId).data?.tasks;
}

/**
 * まとめてつなぐ（親のないチャットだけ。子チャットは planTaskDrop が除く）。ほかのタスクにつながっているものがあれば、確かめを 1 回だけ出す。
 * 1 件ならいつものつなぐ（つなぎ替えなら名前を出して確かめる）。false は確かめでやめた・1 件もつなげなかった
 */
async function linkAll(chats: readonly Chat[], relink: number, projectId: number, task: { number: number; name: string }): Promise<boolean> {
  if (chats.length === 1) return linkChatToTask({ projectId, number: task.number, name: task.name }, chats[0]);
  if (relink > 0 && !(await confirm(relinkConfirm(chats.length, relink, task)))) return false;
  const linked = await eachChat(chats, "タスクにつなげませんでした", async (chat) => {
    // つなぎ替えは落とした時点でほかのタスクにつながっていたものだけ（あとで AI がつないだものは断られて知らせる）
    const detail = await tasksApi("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: task.number }, body: { chat_id: chat.id, relink: chat.task !== null } });
    putTaskDetail(projectId, detail);
  });
  return linked.length > 0;
}

/** まとめて外す（親のないチャットだけ。確かめは出さない）。1 件ならいつもの外す。false は 1 件も外せなかった */
async function unlinkAll(chats: readonly Chat[], projectId: number): Promise<boolean> {
  const [one] = chats;
  if (chats.length === 1 && one.task) return unlinkChatFromTask(projectId, one.task.number, one);
  const unlinked = await eachChat(chats, "タスクから外せませんでした", async (chat) => {
    const number = chat.task?.number;
    if (number === undefined) return;
    putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId: chat.id } }));
  });
  return unlinked.length > 0;
}

/** 落としたチャットをつなぐ・外す（planTaskDrop の結果。タスクなしへ落としたら外す）。false はつなぎ替えをやめた・1 件もつなげなかった（外せなかった） */
async function dropChats(plan: TaskDropPlan<Chat>, { projectId, task }: TaskDropTarget): Promise<boolean> {
  if (task === null) return plan.unlink.length === 0 || unlinkAll(plan.unlink, projectId);
  return plan.link.length === 0 || linkAll(plan.link, plan.relink, projectId, task);
}

export const chatTaskSource: ChatTaskSource = { useTasksOf: useTaskListsOf, drop: dropChats };
