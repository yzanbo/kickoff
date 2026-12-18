// ロックの判定に使う事実を集める（chat の runner の作業中と送信待ち・承認の一覧の回答待ち・店の親子）。決まりは純粋な lockModel.ts、
// 作業を頼まれたチャットの決まりは workerModel.ts。ルート・状態の変更・AI のツール・要約・SSE の送り直しは、どれもここでロックを読む
import { asksInTurn } from "@shared/chat/approvalTypes";
import { isAiTurnState } from "@shared/chat/chatTask";
import type { QueueState } from "@shared/chat/chatLive";
import { chatName, type Chat } from "@shared/chat/types";
import type { TaskLock } from "@shared/tasks/lock";
import { descendantsOf, lineageUpward, type ChatApi, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import type { TaskRow } from "./db/tasks";
import { taskLockOf, type LockChatFacts } from "./lockModel";
import { requestMarkOf } from "./requestGate";

export interface TaskLockDeps {
  chats: Pick<ChatStoreDeps["chats"], "get" | "descendants">;
  runner: Pick<ChatRunner, "isBusy" | "queueState">;
  approvals: Pick<ChatApi["approvals"], "list">;
}

/** ロックを読むのに要るタスクの項目 */
type LockedTask = Pick<TaskRow, "project_id" | "number" | "state" | "worker_chat_id" | "request_number">;

export interface TaskLocks {
  /** そのタスクのいまのロック（ロックしていなければ null） */
  lockOf(task: LockedTask): TaskLock | null;
  /** chatId のチャットが、作業を頼まれたチャットかその子孫か（親をたどって決める。作業を頼まれたチャットがなければ false） */
  underWorker(task: Pick<TaskRow, "worker_chat_id">, chatId: number): boolean;
}

/** 止めたあとに自動で送られる送信待ちがあるか（送信待ちを止めた・1 件目の上に一時停止の印があるなら送られない） */
const sendsAfterStop = (queue: QueueState): boolean => queue.messages.length > 0 && !queue.paused && queue.stops[0] !== 0;

export function createTaskLocks(d: TaskLockDeps): TaskLocks {
  /** チャット 1 件の様子（作業中でなければ送信待ちも承認も見ない。作業中のチャットの送信待ちは runner がもう持っているので、読んでも作らない） */
  const factsOf = (chat: Chat, task: LockedTask | null): LockChatFacts => {
    const idle = { id: chat.id, name: chatName(chat, "ui"), busy: false, answerWaiting: false, hasQueue: false, queuedForTask: false };
    if (!d.runner.isBusy(chat.id)) return idle;
    const queue = d.runner.queueState(chat.id);
    // このタスクのいまの依頼（印の番号がいまの番号と同じ行）だけを見る（古い依頼は送る直前に外れるので、残っていてもロックしない）
    const ofTask = (m: QueueState["messages"][number]) => {
      const mark = requestMarkOf(m);
      return task !== null && task.request_number !== null && mark?.project_id === task.project_id && mark.task_number === task.number && mark.request_number === task.request_number;
    };
    return { ...idle, busy: true, answerWaiting: d.approvals.list({ chatId: chat.id }).some(asksInTurn), hasQueue: sendsAfterStop(queue), queuedForTask: queue.messages.some(ofTask) };
  };
  return {
    lockOf(task) {
      if (!isAiTurnState(task.state) || task.worker_chat_id === null) return null;
      const worker = d.chats.get(task.worker_chat_id);
      if (!worker) return null;
      // 送信待ちの依頼の印を見るのは、作業を頼まれたチャットだけ（ボタンで頼む先は、そのチャット）
      return taskLockOf(task.state, factsOf(worker, task), descendantsOf(d.chats, worker.id).map((c) => factsOf(c, null)));
    },
    underWorker(task, chatId) {
      if (task.worker_chat_id === null) return false;
      const chat = d.chats.get(chatId);
      if (!chat) return false;
      for (const c of lineageUpward(d.chats, chat)) if (c.id === task.worker_chat_id) return true;
      return false;
    },
  };
}
