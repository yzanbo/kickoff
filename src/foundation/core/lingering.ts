// 終わるときに裏の仕事（機能の lingering）を待つ待ち方
import type { Clock } from "./clock";
import { LINGERING_SETTLE_MS } from "./feature";

/** 裏の仕事: 残っている数と、いま待てるもの（どちらも聞くたびに読み直す） */
export interface PendingWork {
  count(): number;
  pending(): Iterable<Promise<unknown>>;
}

/** 裏の仕事がなくなるまで、上限まで待つ（待つ間に始まったものも）。待ち切れなければ false */
export async function settleWork(clock: Pick<Clock, "sleep">, work: PendingWork, limitMs = LINGERING_SETTLE_MS): Promise<boolean> {
  if (work.count() === 0) return true;
  const over = new AbortController();
  const all = async () => {
    while (work.count() > 0) await Promise.allSettled([...work.pending()]);
    return true;
  };
  const finished = await Promise.race([all(), clock.sleep(limitMs, over.signal).then(() => false, () => true)]);
  over.abort();
  return finished;
}
