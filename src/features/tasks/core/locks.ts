// ロックの判定に使う事実を集める（chat の runner の作業中と送信待ち・承認の一覧の回答待ち・店の親子）。決まりは純粋な lockModel.ts、
// 作業を頼まれたチャットの決まりは workerModel.ts。ルート・状態の変更・AI のツール・要約・SSE の送り直しは、どれもここでロックを読む
import { asksInTurn } from "@shared/chat/approvalTypes";
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import type { QueueState } from "@shared/chat/chatLive";
import { heldAfter } from "@shared/chat/queueHold";
import type { ReservedRow } from "@shared/chat/reservation";
import { reservationProceeds, reservationViewOf } from "@shared/chat/reservationView";
import { chatName, type Chat, type QueuedMessage } from "@shared/chat/types";
import type { QueuedStuck, TaskLock } from "@shared/tasks/lock";
import type { TaskStall } from "@shared/tasks/stall";
import { descendantsOf, lineageUpward, type ChatApi, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import type { TaskRow } from "./db/tasks";
import { taskLockOf, type LockChatFacts } from "./lockModel";
import { requestMarkOf } from "./requestMark";
import { taskStallOf, type StallChatFacts } from "./stallModel";

export interface TaskLockDeps {
  chats: Pick<ChatStoreDeps["chats"], "get" | "descendants">;
  runner: Pick<ChatRunner, "isBusy" | "queueState" | "waitsToResume" | "idleWaitOf" | "reservationOf">;
  approvals: Pick<ChatApi["approvals"], "list">;
}

/** ロックを読むのに要るタスクの項目 */
type LockedTask = Pick<TaskRow, "id" | "project_id" | "number" | "state" | "worker_chat_id" | "request_number">;

export interface TaskLocks {
  /** そのタスクのいまのロック（ロックしていなければ null） */
  lockOf(task: LockedTask): TaskLock | null;
  /** AI の番なのに作業していないあいだの、待っている理由（ロック中・青でない・作業を頼まれたチャットがない・待ちがなければ null。見るチャットはロックと同じ） */
  stallOf(task: LockedTask): TaskStall | null;
  /** いまの依頼が、作業を頼まれたチャットで、作業場所を移してから送る予約として待っているか */
  holdsReservation(task: LockedTask): boolean;
  /** いまの依頼が、作業を頼まれたチャットの送信待ちで、まだ待っているか（予約も） */
  requestWaits(task: LockedTask): boolean;
  /** 頼み直す前の依頼 task が、一度も送られないまま外れたか（waited = 頼み直したときに、まだ送信待ちにあった） */
  neverSent(task: LockedTask, waited: boolean): boolean;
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

/**
 * いまの作業を止めたあとに自動で送られる送信待ちがあるか（送信待ちを止めた・1 件目の上に一時停止の印がある・起動したときの確かめに答えていないなら送られない。
 * 止まった作業を再開している間の止め方（paused_until_end）も、途中で止めれば残る）。移る前の予約は、止めると人の答えを待つ。移り終えた予約は、どれも見ずに送る
 */
function sendsAfterStop(queue: QueueState): boolean {
  const head = queue.messages[0];
  if (head?.move) return head.move.stage === "moved" && head.move.wait === null;
  return head !== undefined && !queue.paused && heldAfter(queue, 0) === null;
}

/** 送信待ちの at 番目が、いまの作業が最後まで終わっても送られない理由（順に送られるなら null） */
function stuckAt(queue: QueueState, at: number): QueuedStuck | null {
  const before = queue.messages.slice(0, at);
  // 前の作業が止まって待つ予約も、いまの作業が終われば動くなら待っていない
  if (!queue.reserved_follows && before.some((m) => m.move && m.move.wait !== null)) return "reservation";
  return heldAfter(queue, at);
}

/** 送信待ちの行が、このタスクのいまの依頼か（印の行 ID がこのタスクで、番号がいまの番号と同じ。古い依頼は送る直前に外れるので、残っていても数えない） */
const isRequestOf = (message: Pick<QueuedMessage, "gate">, task: LockedTask): boolean => {
  const mark = task.request_number === null ? null : requestMarkOf(message);
  return mark?.task_id === task.id && mark.request_number === task.request_number;
};

export function createTaskLocks(d: TaskLockDeps): TaskLocks {
  /** このタスクのいまの依頼が、そのチャットで作業場所を移す予約として待っているなら、その行 */
  const reservedRowOf = (chatId: number, task: LockedTask): ReservedRow | null => {
    const row = d.runner.reservationOf(chatId);
    return row && isRequestOf(row, task) ? row : null;
  };
  /** 作業中なのが、予約の用意・移り終えて頼む文を送る準備のためだけか（予約と関係のないタスクでは、作業中に数えない） */
  const onlyMoving = (chatId: number): boolean => {
    const move = d.runner.reservationOf(chatId)?.move;
    return move !== undefined && move.stage !== "waiting" && move.wait === null;
  };
  /** チャット 1 件の様子（作業中でなければ送信待ちも承認も見ない。作業中・予約のあるチャットの送信待ちは runner がもう持っているので、読んでも作らない） */
  const factsOf = (chat: Chat, task: LockedTask | null): LockChatFacts => {
    const idle: LockChatFacts = { id: chat.id, name: chatName(chat, "ui"), busy: false, answerWaiting: false, hasQueue: false, reservation: null, queuedForTask: false };
    const row = task === null ? null : reservedRowOf(chat.id, task);
    const reservation = row === null ? null : reservationProceeds(row, d.runner.queueState(chat.id)) ? "auto" : "held";
    if (!d.runner.isBusy(chat.id)) return { ...idle, reservation };
    const queue = d.runner.queueState(chat.id);
    const requestAt = task === null ? -1 : queue.messages.findIndex((m) => isRequestOf(m, task));
    // 予約の後ろに並んだ依頼は、用意が済めば順に送られる（作業していないことにすると、ほかのチャットへ頼めてしまう）
    if (row === null && requestAt < 0 && onlyMoving(chat.id)) return { ...idle, reservation };
    return {
      ...idle,
      busy: true,
      answerWaiting: d.approvals.list({ chatId: chat.id }).some(asksInTurn),
      hasQueue: sendsAfterStop(queue),
      reservation,
      queuedForTask: requestAt >= 0,
      stuck: requestAt < 0 ? null : stuckAt(queue, requestAt),
    };
  };
  /** 作業していないチャット 1 件の待ち（task を渡せば、送信待ちに残ったいまの依頼も見る） */
  const waitFactsOf = (chat: Chat, task: LockedTask | null): StallChatFacts => {
    const wait = d.runner.idleWaitOf(chat.id);
    const request = wait !== null && task !== null && wait.queue.messages.some((m) => isRequestOf(m, task)) ? { reason: wait.queue.waiting } : null;
    return { id: chat.id, name: chatName(chat, "ui"), resume: wait?.resume ?? null, request };
  };
  /** 作業を頼まれたチャット（青でない・頼んでいない・消したなら undefined） */
  const workerOf = (task: LockedTask): Chat | undefined => (isAiTurnState(task.state) && task.worker_chat_id !== null ? d.chats.get(task.worker_chat_id) : undefined);
  // 送信待ちの依頼の印を見るのは、ロックも止まり方も、作業を頼まれたチャットだけ（ボタンで頼む先は、そのチャット）
  const lockOf = (task: LockedTask): TaskLock | null => {
    const worker = workerOf(task);
    return worker ? taskLockOf(task.state, factsOf(worker, task), descendantsOf(d.chats, worker.id).map((c) => factsOf(c, null))) : null;
  };
  /**
   * 予約が止まっている様子（予約がない・いまの作業が終われば進むなら null。そのチャットで別の指示が作業中でも出す）。
   * ノートの準備・作業場所の片付けだけを待っているなら、済めば人が何もしなくても始まるので、送信待ちの依頼と同じ「順番待ち」で出す
   */
  const reservationStall = (worker: Chat, task: LockedTask): TaskStall | null => {
    const row = reservedRowOf(worker.id, task);
    if (!row) return null;
    const queue = d.runner.queueState(worker.id);
    if (reservationProceeds(row, queue)) return null;
    const chat = { id: worker.id, name: chatName(worker, "ui") };
    const ahead = Math.max(0, queue.messages.findIndex((m) => m.id === row.id));
    const { waiting } = queue;
    const follows = row.move.wait === null && (row.move.stage === "moved" || heldAfter(queue, ahead) === null);
    if (follows && (waiting === "note" || waiting === "workplace")) return { kind: "queue", chat, reason: waiting };
    const { text, error } = reservationViewOf(row, { queue, ahead, working: d.runner.isBusy(worker.id) });
    return { kind: "reservation", chat, text, error };
  };
  /** いまの依頼が、作業を頼まれたチャットの送信待ちにあれば、その行 */
  const waitingRowOf = (task: LockedTask): QueuedMessage | undefined => {
    if (task.worker_chat_id === null) return undefined;
    const queue = d.runner.isBusy(task.worker_chat_id) ? d.runner.queueState(task.worker_chat_id) : d.runner.idleWaitOf(task.worker_chat_id)?.queue;
    return queue?.messages.find((m) => isRequestOf(m, task));
  };
  return {
    lockOf,
    holdsReservation: (task) => task.worker_chat_id !== null && reservedRowOf(task.worker_chat_id, task) !== null,
    requestWaits: (task) => waitingRowOf(task) !== undefined,
    neverSent(task, waited) {
      const row = waited ? waitingRowOf(task) : undefined;
      // 取りやめている途中の予約も、もう送らない
      return waited && (row === undefined || row.move?.wait === "cancelling");
    },
    stallOf(task) {
      const worker = workerOf(task);
      if (!worker) return null;
      const reserved = reservationStall(worker, task);
      if (reserved || lockOf(task) !== null) return reserved;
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
