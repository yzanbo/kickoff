// タスクの止まり方（AI の番の状態なのに、作業を頼んだチャットとその子孫のどれも作業していないあいだの、待っている理由）。ロック（lock.ts。作業中）とは別で、
// ロックがあるあいだは null。コアが求め（tasks/core/stallModel.ts）、1 件の画面の「次にやること」の枠が文とボタンを決める
import type { QueueWaitReason, ResumeWait } from "@shared/chat/chatLive";

/** 待っているチャット */
export interface StallChat {
  id: number;
  name: string;
}

/**
 * queue = いまの依頼が、作業を頼んだチャットの送信待ちに残っている（reason は列の頭が待っている理由。null = 理由がないのに残っている。送る準備の間に止めたときで、自動では送られない）、
 * reservation = いまの依頼が、作業場所を移してから送る予約で、人の答えを待っている（text は待っている理由の文・error は用意に失敗した・送れなかった理由）、
 * resume = 止まった作業の再開を待っている（request_queued = いまの依頼も送信待ちに残っている。新しく頼むと、その依頼が外れる）
 */
export type TaskStall =
  | { kind: "reservation"; chat: StallChat; text: string; error: string | null }
  | { kind: "queue"; chat: StallChat; reason: QueueWaitReason | null }
  | { kind: "resume"; chat: StallChat; wait: ResumeWait; request_queued: boolean };
