// ロックを決める純粋な決まり（AI の番（青）の状態で、作業を頼まれたチャットかその子孫が作業中ならロック）と、作業を頼まれたチャットとその子孫の外の AI への断りの文。
// チャットの様子（作業中・回答待ち・送信待ち）を集めるのは locks.ts
import { isAiTurnState, type TaskState } from "@shared/chat/chatTask";
import { lockAiNotice, type QueuedStuck, type TaskLock, type TaskLockKind } from "@shared/tasks/lock";

/** ロックを決めるのに集めた、チャット 1 件の様子 */
export interface LockChatFacts {
  id: number;
  name: string;
  /** コアがターンを開いているか（runner の isBusy。自動の再開待ちと「再開しますか」の確かめのカードは、ターンを開いていないので入らない） */
  busy: boolean;
  /** ターンの中で承認・質問の答えを待っているか（答えるとすぐ同じ作業が続く） */
  answerWaiting: boolean;
  /** 止めたあとに自動で送られる送信待ちがあるか */
  hasQueue: boolean;
  /** このタスクのいまの依頼が、作業場所を移してから送る予約で待っている（auto = 人が何もしなくても進む・held = 人の答えを待っている・null = 予約でない） */
  reservation: "auto" | "held" | null;
  /** 送信待ちに、このタスクのいまの依頼（印の番号がタスクのいまの依頼の番号と同じ行）が残っているか */
  queuedForTask: boolean;
  /** その依頼が、いまの作業が終わっても送られない理由（自動で送られるなら null。依頼が残っていなければ省ける） */
  stuck?: QueuedStuck | null;
}

/**
 * タスクのロック（青でない・作業を頼まれたチャットがない・そのチャットと子孫のどれも作業中でなければ null）。descendants は作業を頼まれたチャットの子孫（descendantsOf の並び）。
 * 予約で頼んだタスクは、チャットが作業中かでなく予約の進み方で決める（自動で進むならロックし、人の答えを待つなら、ほかの指示の作業中でもロックしない）。
 * 種類は、送信待ちから消すと外れるもの（queued）・答えると続くもの（answer_waiting）・止めると外れるもの（busy）の順に見る。
 * busy で知らせに出すのは、作業を頼まれたチャット自身が作業中ならそれ、でなければ作業中の子孫（どれを止めればよいか分かるように）
 */
export function taskLockOf(state: TaskState, worker: LockChatFacts | null, descendants: readonly LockChatFacts[]): TaskLock | null {
  if (!isAiTurnState(state) || worker === null) return null;
  const lockOn = (kind: TaskLockKind, chat: LockChatFacts): TaskLock => ({ kind, chat_id: chat.id, chat_name: chat.name, has_queue: chat.hasQueue });
  if (worker.reservation !== null) return worker.reservation === "auto" ? lockOn("reserved", worker) : null;
  const busy = [worker, ...descendants].filter((c) => c.busy);
  const first = busy[0];
  if (first === undefined) return null;
  // 送信待ちに入れた依頼は、作業を頼まれたチャットがほかの作業をしているあいだ待つ（止めると次がすぐ送られるので、消すよう知らせる）
  if (worker.busy && worker.queuedForTask) return { ...lockOn("queued", worker), ...(worker.stuck ? { stuck: worker.stuck } : {}) };
  const waiting = busy.find((c) => c.answerWaiting);
  return lockOn(waiting ? "answer_waiting" : "busy", waiting ?? first);
}

/** ロック中に、作業を頼まれたチャットとその子孫の外の AI が状態を移す・作業の書き込みをするのを断る文（AI が次にどうするかも添える） */
export const aiLockRefusal = (lock: TaskLock): string =>
  `${lockAiNotice(lock)}（チャット ID ${lock.chat_id}）。そのチャットとその子チャットの作業が終わるまで、ほかのチャットからはこのタスクの状態を移せず、作業の書き込みもできません。利用者に伝えて、終わるのを待つか止めてもらってください`;
