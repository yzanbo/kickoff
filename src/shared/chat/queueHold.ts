// 照合で止めた送信待ちの先頭の保留の見せ方（パソコンの送信待ちの一覧とスマホの送信待ちのカードで同じ）
import type { QueueGateHold, QueueState } from "./chatLive";

/**
 * 知らせに出す保留と、見出しに出す保留の理由。
 * 知らせは保留があればいつも出す（waiting は作業中・止めているなどを照合より先に返すので、waiting では決めない）。
 * 見出しの理由は、送信待ちを止めている間は出さない（利用者が止めたことを先に見せ、保留の理由は知らせで見せる）
 */
export function queueHoldView(queue: Pick<QueueState, "hold">, paused: boolean): { notice: QueueGateHold | null; headReason: string | null } {
  return { notice: queue.hold, headReason: paused || queue.hold === null ? null : queue.hold.reason };
}
