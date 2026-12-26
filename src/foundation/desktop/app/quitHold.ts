// 利用者が終えるとき（⌘Q など）に、頼まれた仕事（コアの finishBeforeQuit）が全部済むまで、ウィンドウを隠して待つ（Electron に依らない。shutdown.ts が使う）。
// 済むまでの上限はない。待つのをやめるのは、もう一度終了を頼まれた・開き直した・進まないまま HOLD_STILL_MS がたった・コアが答えないとき
import type { Clock } from "@/foundation/core/clock";

/** 残りを聞く間 */
export const HOLD_POLL_MS = 500;
/** 1 件がこの間たっても済まなければ、進まないとみて終える（残りは次の起動で知らせる） */
export const HOLD_STILL_MS = 5 * 60_000;
/** コアが続けて答えなければ、待たずに終える */
export const HOLD_SILENT_MS = 30_000;
/** 1 回聞くのにかかったと数える上限（Mac が眠っていた間を入れない。RPC の workBeforeQuit の上限と同じ） */
export const HOLD_ASK_MS = 1000;

/** done = 全部済んだ（待つものがなかったときも）/ skipped = もう一度終了を頼まれた / reopened = 開き直した（終えるのをやめる）/ stuck = 進まない・答えない */
export type HoldEnd = "done" | "skipped" | "reopened" | "stuck";

export interface QuitHoldDeps {
  /** 残りの数をコアに聞く */
  remaining(): Promise<number>;
  /** コアのプロセスが動いているか（詰まって答えないだけなら true） */
  alive(): boolean;
  /** 待ち始める（ウィンドウを隠す。remaining の null = まだ聞けていない）。利用者が開き直したら onReopen を呼ぶ。返した関数は、待ち終えたら呼ぶ */
  enter(remaining: number | null, onReopen: () => void): () => void;
  clock: Pick<Clock, "sleep" | "now">;
}

/** skip = 待たずに終える合図 */
export async function holdQuit({ remaining, alive, enter, clock }: QuitHoldDeps, skip: AbortSignal): Promise<HoldEnd> {
  /** 答え（聞けなければ null）と、かかった時間 */
  const ask = async (): Promise<{ now: number | null; tookMs: number }> => {
    const from = clock.now();
    const now = await remaining().catch(() => null);
    return { now, tookMs: Math.min(HOLD_ASK_MS, Math.max(0, clock.now() - from)) };
  };
  const first = await ask();
  let left = first.now;
  if (skip.aborted) return "skipped";
  // 消している最中のコアは少しの間答えないことがあるので、動いていれば、隠したまま聞き直す
  if (left === 0 || (left === null && !alive())) return "done";
  const reopened = new AbortController();
  const leave = enter(left, () => reopened.abort());
  const signal = AbortSignal.any([skip, reopened.signal]);
  // 時刻の差ではなく、聞いた回数と聞くのにかかった時間で数える（Mac が眠っていた間を、進まなかった時間に入れない）
  let still = 0;
  let silent = left === null ? first.tookMs : 0;
  try {
    for (;;) {
      await clock.sleep(HOLD_POLL_MS, signal).catch(() => {});
      const { now, tookMs } = signal.aborted ? { now: null, tookMs: 0 } : await ask();
      if (reopened.signal.aborted) return "reopened";
      if (skip.aborted) return "skipped";
      if (now === 0) return "done";
      const passed = HOLD_POLL_MS + tookMs;
      silent = now === null ? silent + passed : 0;
      still = now === null || now === left ? still + passed : 0;
      left = now ?? left;
      if (silent >= HOLD_SILENT_MS || still >= HOLD_STILL_MS) return "stuck";
    }
  } finally {
    leave();
  }
}
