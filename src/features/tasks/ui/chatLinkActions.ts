// チャットをタスクにつなぐ・外す（1 件の画面の「チャット」の欄と、チャットの右クリックで同じもの）。つなぎ替えは確かめてから、失敗はお知らせで出す
import { formatTaskNumber, TASK_LINK_LABELS } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { chatTitle } from "@/features/chat/ui";
import { tasksApi } from "./api";
import { putTaskDetail } from "./stores";

/** つなぐ先のタスク（番号と、確かめに出す名前） */
export interface LinkTarget {
  projectId: number;
  number: number;
  name: string;
}

/** 失敗の出し方（省けばお知らせのダイアログ。チャットの右クリックからは、メニューと同じお知らせに渡す） */
type OnFail = (message: string) => void;

const failWith = (title: string, onFail: OnFail | undefined) => (e: unknown) => (onFail ? onFail(errorMessage(e)) : void reportFailure(title)(e));

/**
 * チャットをタスクに直につなぐ。ほかのタスクにつながっていれば（親から引き継いだ・ファイルのチャットも）、つなぎ替えるか確かめる。
 * 応答の 1 件は店に入れる（チャットと子孫に添えるタスクは、知らせ chat で一覧に届く）。つないだら true
 */
export async function linkChatToTask(target: LinkTarget, chat: Chat, onFail?: OnFail): Promise<boolean> {
  const { projectId, number, name } = target;
  const other = chat.task && chat.task.number !== number ? chat.task : null;
  if (other) {
    const ok = await confirm({
      title: `${formatTaskNumber(number)} ${name} につなぎ替えますか？`,
      message: `「${chatTitle(chat.title)}」は ${formatTaskNumber(other.number)} ${other.name} の${TASK_LINK_LABELS[other.link]}です。つなぎ替えると、${formatTaskNumber(other.number)} から外れます（どちらのタスクの記録にも残ります）。`,
      confirmLabel: "つなぎ替える",
    });
    if (!ok) return false;
  }
  try {
    const body = { chat_id: chat.id, relink: other !== null };
    putTaskDetail(projectId, await tasksApi("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body }));
    return true;
  } catch (e) {
    failWith("チャットをタスクにつなげませんでした", onFail)(e);
    return false;
  }
}

/** チャットをタスクから外す（直につないだものは外し、親から引き継いだものは引き継ぎを外す。そこから引き継いでいた子孫も外れる） */
export async function unlinkChatFromTask(projectId: number, number: number, chat: Chat, onFail?: OnFail): Promise<void> {
  try {
    putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId: chat.id } }));
  } catch (e) {
    failWith("チャットをタスクから外せませんでした", onFail)(e);
  }
}
