// タスクの止まり方を選ぶ純粋な決まり（ロックのない AI の番のタスクに、どの待ちを出すか）。チャットの様子を集めるのは locks.ts
import type { QueueWaitReason, ResumeWait } from "@shared/chat/chatLive";
import type { StallChat, TaskStall } from "@shared/tasks/stall";

/** 作業していないチャット 1 件の待ち */
export interface StallChatFacts extends StallChat {
  /** 止まった作業の再開の待ち（なければ null） */
  resume: ResumeWait | null;
  /** 送信待ちに残った、このタスクのいまの依頼の様子（残っていなければ null。reason は列の頭が待っている理由） */
  request: { reason: QueueWaitReason | null } | null;
}

/** 再開の待ちを出す順（人の答えが要るもの → もう動き出すもの → 長く待つもの） */
const RESUME_ORDER: Record<ResumeWait["kind"], number> = { asking: 0, resuming: 1, workplace: 2, reconnect: 3, usage_limit: 4 };

/** 送信待ちが、再開の待ちのために止まっている理由か（そのチャットの再開の待ちで答える） */
const isResumeReason = (reason: QueueWaitReason | null): boolean => reason === "recovery" || reason === "hold";

const chatOf = ({ id, name }: StallChatFacts): StallChat => ({ id, name });

/**
 * 止まり方（待ちがなければ null）。いまの依頼が送信待ちに残っていれば、それを先に出す（新しく頼むと外れるため）。ただし、送信待ちが再開の待ちのために
 * 止まっていれば、再開の待ちで答える。再開の待ちがないのに止まっている（枠の戻る時刻が分からない・自動の再開を切っている）ときは、送信待ちのまま出す。
 * 同じ種類の待ちは、作業を頼んだチャットを先にする
 */
export function taskStallOf(worker: StallChatFacts, descendants: readonly StallChatFacts[]): TaskStall | null {
  if (worker.request) {
    if (worker.resume && isResumeReason(worker.request.reason)) return { kind: "resume", chat: chatOf(worker), wait: worker.resume, request_queued: true };
    return { kind: "queue", chat: chatOf(worker), reason: worker.request.reason };
  }
  const waits = [worker, ...descendants].flatMap((chat) => (chat.resume ? [{ chat, wait: chat.resume }] : []));
  // 並べ替えは安定なので、同じ種類なら渡した順（作業を頼んだチャットが先）のまま
  const first = waits.sort((a, b) => RESUME_ORDER[a.wait.kind] - RESUME_ORDER[b.wait.kind])[0];
  return first ? { kind: "resume", chat: chatOf(first.chat), wait: first.wait, request_queued: false } : null;
}
