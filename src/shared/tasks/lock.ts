// タスクのロック（AI の番（青）の状態で、作業を頼まれたチャットかその子孫が作業中のあいだ、人もほかのチャットの AI も状態を移せない決まり）の形と知らせの文。
// コアの断り（ルート・AI のツール）と画面の知らせが同じ文を使うので、ここに 1 か所だけ置く
import type { QueueHold } from "@shared/chat/queueHold";

/** ロックの種類（reserved = このタスクの依頼が、作業場所を移してから送る予約で待っている・用意している・queued = 作業を頼まれたチャットの送信待ちにこのタスクのいまの依頼がある・answer_waiting = ターンの中で答えを待っている・busy = ほかの作業中） */
export const TASK_LOCK_KINDS = ["busy", "answer_waiting", "queued", "reserved"] as const;
export type TaskLockKind = (typeof TASK_LOCK_KINDS)[number];

/** 送信待ちの依頼が自動で送られない理由: 前で作業場所を移す予約が人の答えを待っている・送信待ちを止めている・起動したときの確かめに答えていない */
export type QueuedStuck = "reservation" | QueueHold;

/** タスクのロック（ロックしていなければ要約の lock は null） */
export interface TaskLock {
  kind: TaskLockKind;
  /** 知らせに出すチャット（止める・答える・送信待ちから消す先。作業を頼まれたチャットか、その作業中の子孫） */
  chat_id: number;
  chat_name: string;
  /** そのチャットに自動で送られる送信待ちがあるか（止めても次が送られて、また作業中になるため） */
  has_queue: boolean;
  /** queued の依頼が、いまの作業が終わっても送られない理由（自動で送られるなら省く） */
  stuck?: QueuedStuck;
}

/** 知らせに出すチャットの名前の長さの上限（画面の chatTargetName と同じ） */
const LOCK_CHAT_NAME_MAX = 16;

/** 知らせの「チャット「名前」」（長い名前は省く） */
export const lockChatLabel = (lock: Pick<TaskLock, "chat_name">): string => {
  const name = lock.chat_name;
  return `チャット「${name.length > LOCK_CHAT_NAME_MAX ? `${name.slice(0, LOCK_CHAT_NAME_MAX - 1)}…` : name}」`;
};

/** can = 外れたらできること（「移せます」「頼めます」）。answered = 回答待ちの後ろの文 */
const lockNotice = (lock: TaskLock, can: string, answered: string): string => {
  const chat = lockChatLabel(lock);
  switch (lock.kind) {
    case "queued":
      return `${chat}の送信待ちに入っています。送信待ちから消すと${can}`;
    case "reserved":
      return `${chat}に、作業場所を移してから始める予約があります。予約をやめると${can}`;
    case "answer_waiting":
      return `${chat}の AI が返事を待っています。${answered}`;
    case "busy":
      // 止めても送信待ちの次がすぐ送られて、また作業中になるので、送信待ちを先に止めるよう添える
      return `${chat}で AI が作業中です。${lock.has_queue ? `送信待ちを止めてから止めると${can}` : `止めてから${can}`}`;
  }
};

/** 人が状態を移すとき（メニュー・ドラッグ・知らせのボタン・元に戻す）の知らせ */
export const lockMoveNotice = (lock: TaskLock): string => lockNotice(lock, "移せます", "止めると移せます（答えると作業が続きます）");

/** ［続ける］などの頼むボタンで頼むときの知らせ */
export const lockAskNotice = (lock: TaskLock): string => lockNotice(lock, "頼めます", "答えると続きます");

/** 作業を頼まれたチャットとその子孫の外の AI への断り */
export const lockAiNotice = (lock: TaskLock): string => `${lockChatLabel(lock)}${lock.kind === "reserved" ? "に、このタスクを始める予約があります" : "で AI が作業中です"}`;
