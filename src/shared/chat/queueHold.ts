// いまの作業が最後まで終わっても、送信待ちが進まない理由（純粋。予約の行・送信待ちの見出し・ノートの件数・タスクのロックで同じ決まり）
import type { QueueState } from "./chatLive";

/** paused = 送信待ちを止めている（一時停止・線）・hold = 起動したときの確かめで、送信待ちを送るかを聞いている */
export type QueueHold = "paused" | "hold";

/** いまの作業が終わっても、送信待ちを止めたままか（止まった作業を再開している間だけ止めているなら、終われば送るので false） */
export const staysPaused = (queue: Partial<Pick<QueueState, "paused" | "paused_until_end">>): boolean => queue.paused === true && !queue.paused_until_end;

/** 送信待ちの at 番目まで、いまの作業が終わっても進まない理由（順に進むなら null）。移り終えた予約は、これを見ずに送る（machine/outbox.ts の sendMoved） */
export function heldAfter(queue: Partial<Pick<QueueState, "paused" | "paused_until_end" | "stops" | "restart_held">>, at: number): QueueHold | null {
  if (staysPaused(queue) || queue.stops?.some((k) => k <= at)) return "paused";
  return queue.restart_held ? "hold" : null;
}
