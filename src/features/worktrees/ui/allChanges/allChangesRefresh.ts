// 全変更の数の取り直しの予定: 知らせ（チャットが動いた・ブランチが変わった・ウィンドウに戻った）を受けたプロジェクトを少し待ってまとめ、1 回で聞く。
// 聞いている最中に頼まれた分は、終わってから聞く（コアの数えは git を何本も流すので、重ねて頼まない）
import type { Timers } from "@shared/foundation/time";

/**
 * 知らせから聞き直すまで待つ時間（Git の状態の店と同じ）。続けて届く知らせは最初の知らせから数えて 1 回にまとめる
 * （届くたびに待ち直すと、AI が作業している間はいつまでも数え直さない）
 */
export const ALL_CHANGES_DELAY_MS = 1500;

export interface RefreshQueueDeps {
  timers: Timers;
  /** ids のプロジェクトを数え直す（終わるまで待てる。失敗は渡す側が扱う） */
  run(ids: number[]): Promise<void>;
}

export function createRefreshQueue({ timers, run }: RefreshQueueDeps) {
  const pending = new Set<number>();
  let cancel: (() => void) | undefined;
  let dueAt = 0;
  let running = false;
  /** 聞いている最中に頼まれた分を、終わってから聞くまでの待ち（頼まれたうちいちばん短いもの） */
  let afterRun: number | undefined;
  let stopped = false;

  function schedule(delay: number) {
    const due = timers.now() + delay;
    if (cancel && dueAt <= due) return;
    cancel?.();
    dueAt = due;
    cancel = timers.timer(flush, delay);
  }

  function flush() {
    cancel = undefined;
    if (stopped || pending.size === 0) return;
    const ids = [...pending];
    pending.clear();
    running = true;
    void run(ids).finally(() => {
      running = false;
      const delay = afterRun;
      afterRun = undefined;
      if (!stopped && pending.size > 0) schedule(delay ?? ALL_CHANGES_DELAY_MS);
    });
  }

  return {
    /** ids を delay（ms）のうちに数え直す（待っている 1 回があれば、それに入れる。それより急ぐなら早める） */
    request(ids: Iterable<number>, delay = ALL_CHANGES_DELAY_MS) {
      if (stopped) return;
      for (const id of ids) pending.add(id);
      if (running) afterRun = Math.min(afterRun ?? delay, delay);
      else schedule(delay);
    },
    /** やめる（画面を離れた。待っている頼みは捨てる） */
    stop() {
      stopped = true;
      cancel?.();
      cancel = undefined;
      pending.clear();
    },
  };
}
