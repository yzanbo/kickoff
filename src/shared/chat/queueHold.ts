// いまの作業が最後まで終わっても、送信待ちが進まない理由（純粋。予約の行・送信待ちの見出し・ノートの件数・タスクのロックで同じ決まり）
import type { QueueState } from "./chatLive";

/** paused = 送信待ちを止めている（一時停止・線）・hold = 起動したときの確かめで、送信待ちを送るかを聞いている */
export type QueueHold = "paused" | "hold";

/** いまの作業が終わっても、送信待ちを止めたままか（止まった作業を再開している間だけ止めているなら、終われば送るので false） */
export const staysPaused = (queue: Partial<Pick<QueueState, "paused" | "paused_until_end">>): boolean => queue.paused === true && !queue.paused_until_end;

/** 送信待ちの at 番目より前に、人の答えを待つ予約があるか（前の作業が止まって待つ予約も、いまの作業が終われば動くなら待っていない） */
export const behindReservation = (queue: Pick<QueueState, "messages" | "reserved_follows">, at: number): boolean =>
  !queue.reserved_follows && queue.messages.slice(0, at).some((m) => m.move !== undefined && m.move.wait !== null);

/** 送信待ちの at 番目まで、いまの作業が終わっても進まない理由（順に進むなら null）。先頭の予約には、これを見ずに進むものがある（reservation.ts の skipsHold） */
export function heldAfter(queue: Partial<Pick<QueueState, "paused" | "paused_until_end" | "stops" | "restart_held">>, at: number): QueueHold | null {
  if (staysPaused(queue) || queue.stops?.some((k) => k <= at)) return "paused";
  return queue.restart_held ? "hold" : null;
}
