// tasks が chatList の登録先 chatTaskSources に渡すもの: タスク別のまとまりに出すタスクの一覧と、
// タスクのまとまり（サイドバーの見出し・ボードのレーン・タブのまとまり）へ落としたチャットをつなぐ・外す操作
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { chatTitle } from "@/features/chat/ui";
import type { ChatTaskSource, TaskDropPlan, TaskDropTarget } from "@/features/chatList/ui";
import { tasksApi } from "./api";
import { linkChatToTask, unlinkChatFromTask } from "./chatLinkActions";
import { alreadyDone, relinkConfirm } from "./chatDropModel";
import { putTaskDetail, useTaskBoardsOf } from "./stores";

/** 渡したプロジェクトのタスクの一覧を引く関数（一覧の並び compareTasks のまま。読み込み中・読めなければ undefined） */
function useTaskListsOf(projectIds: readonly number[]): (projectId: number) => readonly TaskSummary[] | undefined {
  const boardOf = useTaskBoardsOf(projectIds);
  return (projectId) => boardOf(projectId).data?.tasks;
}

/** 断られたものを最後にまとめて知らせる（1 件ずつ送るので、途中で断られても残りは続ける） */
async function sendEach(chats: readonly Chat[], failed: string, send: (chat: Chat) => Promise<void>): Promise<void> {
  const failures: string[] = [];
  for (const chat of chats) {
    try {
      await send(chat);
    } catch (e) {
      failures.push(`「${chatTitle(chat.title)}」: ${errorMessage(e)}`);
    }
  }
  if (failures.length > 0) await alert(`${failures.length} 件は${failed}`, failures.slice(0, 5).join("\n"));
}

/**
 * まとめてつなぐ（先祖から順。親をつないで引き継いだ子チャットは飛ばす）。ほかのタスクにつながっているものがあれば、確かめを 1 回だけ出す。
 * 1 件ならいつものつなぐ（つなぎ替えなら名前を出して確かめる）。false は確かめでやめた・1 件をつなげなかった
 */
async function linkAll(chats: readonly Chat[], relink: number, projectId: number, task: { number: number; name: string }): Promise<boolean> {
  if (chats.length === 1) return linkChatToTask({ projectId, number: task.number, name: task.name }, chats[0]);
  if (relink > 0 && !(await confirm(relinkConfirm(chats.length, relink, task)))) return false;
  let latest: TaskDetail | undefined;
  await sendEach(chats, "タスクにつなげませんでした", async (chat) => {
    if (alreadyDone(latest, chat.id, "link")) return;
    // つなぎ替えは落とした時点でほかのタスクにつながっていたものだけ（あとで AI がつないだものは断られて知らせる）
    latest = await tasksApi("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: task.number }, body: { chat_id: chat.id, relink: chat.task !== null } });
    putTaskDetail(projectId, latest);
  });
  return true;
}

/** まとめて外す（先祖から順。確かめは出さない。親を外して一緒に外れた子チャットは飛ばす）。1 件ならいつもの外す */
async function unlinkAll(chats: readonly Chat[], projectId: number): Promise<void> {
  const [one] = chats;
  if (chats.length === 1 && one.task) return unlinkChatFromTask(projectId, one.task.number, one);
  const latest = new Map<number, TaskDetail>();
  await sendEach(chats, "タスクから外せませんでした", async (chat) => {
    const number = chat.task?.number;
    if (number === undefined || alreadyDone(latest.get(number), chat.id, "unlink")) return;
    const detail = await tasksApi("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId: chat.id } });
    latest.set(number, detail);
    putTaskDetail(projectId, detail);
  });
}

/** 落としたチャットをつなぐ・外す（planTaskDrop の結果。タスクなしへ落としたら外す）。false はつなぎ替えをやめた・1 件をつなげなかった */
async function dropChats(plan: TaskDropPlan<Chat>, { projectId, task }: TaskDropTarget): Promise<boolean> {
  if (task === null) {
    await unlinkAll(plan.unlink, projectId);
    return true;
  }
  return plan.link.length === 0 || linkAll(plan.link, plan.relink, projectId, task);
}

export const chatTaskSource: ChatTaskSource = { useTasksOf: useTaskListsOf, drop: dropChats };
