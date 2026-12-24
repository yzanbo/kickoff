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
 * 1 件ならいつものつなぐ（つなぎ替えなら名前を出して確かめる）。つなげたものを返す（確かめでやめたら空）
 */
async function linkAll(chats: readonly Chat[], relink: number, projectId: number, task: { number: number; name: string }): Promise<readonly Chat[]> {
  if (chats.length === 1) return (await linkChatToTask({ projectId, number: task.number, name: task.name }, chats[0])) ? chats : [];
  if (relink > 0 && !(await confirm(relinkConfirm(chats.length, relink, task)))) return [];
  return eachChat(chats, "タスクにつなげませんでした", async (chat) => {
    // つなぎ替えは落とした時点でほかのタスクにつながっていたものだけ（あとで AI がつないだものは断られて知らせる）
    const detail = await tasksApi("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: task.number }, body: { chat_id: chat.id, relink: chat.task !== null } });
    putTaskDetail(projectId, detail);
  });
}

/** まとめて外す（親のないチャットだけ。確かめは出さない）。1 件ならいつもの外す。外せたものを返す */
async function unlinkAll(chats: readonly Chat[], projectId: number): Promise<readonly Chat[]> {
  const [one] = chats;
  if (chats.length === 1 && one.task) return (await unlinkChatFromTask(projectId, one.task.number, one)) ? chats : [];
  return eachChat(chats, "タスクから外せませんでした", async (chat) => {
    const number = chat.task?.number;
    if (number === undefined) return;
    putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId: chat.id } }));
  });
}

/** 落としたチャットをつなぐ・外す（planTaskDrop の結果。タスクなしへ落としたら外す）。できたチャットを返す（つなぐ・外すものがなければ空） */
async function dropChats(plan: TaskDropPlan<Chat>, { projectId, task }: TaskDropTarget): Promise<readonly Chat[]> {
  if (task === null) return plan.unlink.length === 0 ? [] : unlinkAll(plan.unlink, projectId);
  return plan.link.length === 0 ? [] : linkAll(plan.link, plan.relink, projectId, task);
}

export const chatTaskSource: ChatTaskSource = { useTasksOf: useTaskListsOf, drop: dropChats };
