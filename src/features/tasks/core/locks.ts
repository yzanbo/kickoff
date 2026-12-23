// ロックの判定に使う事実を集める（chat の runner の作業中と送信待ち・承認の一覧の回答待ち・店の親子）。決まりは純粋な lockModel.ts、
// 作業を頼まれたチャットの決まりは workerModel.ts。ルート・状態の変更・AI のツール・要約・SSE の送り直しは、どれもここでロックを読む
import { asksInTurn } from "@shared/chat/approvalTypes";
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { QueueState } from "@shared/chat/chatLive";
import { chatName, type Chat } from "@shared/chat/types";
import type { TaskLock } from "@shared/tasks/lock";
import type { TaskStall } from "@shared/tasks/stall";
import { descendantsOf, lineageUpward, type ChatApi, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import type { TaskRow } from "./db/tasks";
import { taskLockOf, type LockChatFacts } from "./lockModel";
import { requestMarkOf } from "./requestGate";
import { taskStallOf, type StallChatFacts } from "./stallModel";

export interface TaskLockDeps {
  chats: Pick<ChatStoreDeps["chats"], "get" | "descendants">;
  runner: Pick<ChatRunner, "isBusy" | "queueState" | "waitsToResume" | "idleWaitOf">;
  approvals: Pick<ChatApi["approvals"], "list">;
}

/** ロックを読むのに要るタスクの項目 */
type LockedTask = Pick<TaskRow, "id" | "project_id" | "number" | "state" | "worker_chat_id" | "request_number">;

export interface TaskLocks {
  /** そのタスクのいまのロック（ロックしていなければ null） */
  lockOf(task: LockedTask): TaskLock | null;
  /** AI の番なのに作業していないあいだの、待っている理由（ロック中・青でない・作業を頼まれたチャットがない・待ちがなければ null。見るチャットはロックと同じ） */
  stallOf(task: LockedTask): TaskStall | null;
  /** chatId のチャットが、作業を頼まれたチャットかその子孫か（親をたどって決める。作業を頼まれたチャットがなければ false） */
  underWorker(task: Pick<TaskRow, "worker_chat_id">, chatId: number): boolean;
  /**
   * そのチャットを作業を頼まれたチャットとみなしたときの、状態 state でのロック（片付けの知らせの［完了にしない］で青へ戻せるか。完了・取消にした AI の
   * チャットとその子孫の作業中で決める。青でない・チャットがない（null・消した）なら null）
   */
  chatLockOf(state: TaskState, chatId: number | null): TaskLock | null;
  /** そのチャットが作業中か（コアがターンを開いているか。片付けの知らせの、つないだチャットの作業中） */
  busy(chatId: number): boolean;
  /** そのチャットに待っている再開があるか（片付けの知らせの、再開を待っているチャットの数） */
  waits(chatId: number): boolean;
  /** ロックを決めるのに見るチャット（chatId のチャットとその子孫の ID。lockOf・chatLockOf が見るもの。null なら空。見張りが求め直すタスクを絞るのに使う） */
  familyOf(chatId: number | null): number[];
}

/** 止めたあとに自動で送られる送信待ちがあるか（送信待ちを止めた・1 件目の上に一時停止の印があるなら送られない） */
const sendsAfterStop = (queue: QueueState): boolean => queue.messages.length > 0 && !queue.paused && queue.stops[0] !== 0;

/** 送信待ちに、このタスクのいまの依頼（印の行 ID がこのタスクで、番号がいまの番号と同じ行）があるか（古い依頼は送る直前に外れるので、残っていても数えない） */
const holdsRequestOf = (queue: QueueState, task: LockedTask): boolean =>
  task.request_number !== null &&
  queue.messages.some((m) => {
    const mark = requestMarkOf(m);
    return mark?.task_id === task.id && mark.request_number === task.request_number;
  });

export function createTaskLocks(d: TaskLockDeps): TaskLocks {
  /** チャット 1 件の様子（作業中でなければ送信待ちも承認も見ない。作業中のチャットの送信待ちは runner がもう持っているので、読んでも作らない） */
  const factsOf = (chat: Chat, task: LockedTask | null): LockChatFacts => {
    const idle = { id: chat.id, name: chatName(chat, "ui"), busy: false, answerWaiting: false, hasQueue: false, queuedForTask: false };
    if (!d.runner.isBusy(chat.id)) return idle;
    const queue = d.runner.queueState(chat.id);
    return { ...idle, busy: true, answerWaiting: d.approvals.list({ chatId: chat.id }).some(asksInTurn), hasQueue: sendsAfterStop(queue), queuedForTask: task !== null && holdsRequestOf(queue, task) };
  };
  /** 作業していないチャット 1 件の待ち（task を渡せば、送信待ちに残ったいまの依頼も見る） */
  const waitFactsOf = (chat: Chat, task: LockedTask | null): StallChatFacts => {
    const wait = d.runner.idleWaitOf(chat.id);
    const request = wait !== null && task !== null && holdsRequestOf(wait.queue, task) ? { reason: wait.queue.waiting } : null;
    return { id: chat.id, name: chatName(chat, "ui"), resume: wait?.resume ?? null, request };
  };
  /** 作業を頼まれたチャット（青でない・頼んでいない・消したなら undefined） */
  const workerOf = (task: LockedTask): Chat | undefined => (isAiTurnState(task.state) && task.worker_chat_id !== null ? d.chats.get(task.worker_chat_id) : undefined);
  // 送信待ちの依頼の印を見るのは、ロックも止まり方も、作業を頼まれたチャットだけ（ボタンで頼む先は、そのチャット）
  const lockOf = (task: LockedTask): TaskLock | null => {
    const worker = workerOf(task);
    return worker ? taskLockOf(task.state, factsOf(worker, task), descendantsOf(d.chats, worker.id).map((c) => factsOf(c, null))) : null;
  };
  return {
    lockOf,
    stallOf(task) {
      const worker = workerOf(task);
      if (!worker || lockOf(task) !== null) return null;
      return taskStallOf(waitFactsOf(worker, task), descendantsOf(d.chats, worker.id).map((c) => waitFactsOf(c, null)));
    },
    underWorker(task, chatId) {
      if (task.worker_chat_id === null) return false;
      const chat = d.chats.get(chatId);
      if (!chat) return false;
      for (const c of lineageUpward(d.chats, chat)) if (c.id === task.worker_chat_id) return true;
      return false;
    },
    chatLockOf(state, chatId) {
      if (!isAiTurnState(state) || chatId === null) return null;
      const chat = d.chats.get(chatId);
      if (!chat) return null;
      // 完了・取消にしたあとは頼むボタンの依頼がないので、送信待ちの依頼の印は見ない
      return taskLockOf(state, factsOf(chat, null), descendantsOf(d.chats, chat.id).map((c) => factsOf(c, null)));
    },
    busy: (chatId) => d.runner.isBusy(chatId),
    waits: (chatId) => d.runner.waitsToResume(chatId),
    familyOf: (chatId) => (chatId === null ? [] : [chatId, ...descendantsOf(d.chats, chatId).map((c) => c.id)]),
  };
}
