import { useEffect, useState } from "react";

/** 1 秒ごと（経過の秒・再開までの残り秒など） */
export const TICK_SECOND = 1000;
/** 動きの目安（「動きがありません」・最後の動きからの時間）を見直す間隔 */
export const TICK_ACTIVITY = 15_000;
/** 分の単位の表示（「5分前」「作業中 3分」）を見直す間隔 */
export const TICK_RELATIVE = 30_000;

/**
 * いまの時刻（ミリ秒）。ms ごとに描き直す（「5分前」・リセットまでの残りなど、時間とともに変わる表示を進める）。ms が null なら描き直さない（作業中でないときなど）。
 * 時刻は必ずこの戻り値で計算する: 描く中で Date.now() を直に読むと、React Compiler が時刻を入力と見なさず、描き直しても初めの結果を使い回して表示が止まる。
 * 時間で変わる値を出す部品だけで呼ぶ（親で呼んでも、時刻を渡さない子は描き直されない。App・画面全体で呼ぶと、その下がすべて時計ごとに描き直る）
 */
export function useNow(ms: number | null): number {
  // React Compiler から外す: Date.now() は入力のない計算と見なされ、最適化するとこの中でも初めの時刻を使い回す
  "use no memo";
  const [, setTick] = useState(0);
  useEffect(() => {
    if (ms === null) return;
    const timer = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(timer);
  }, [ms]);
  // state に持たず、描くたびに読む（時計を止めている間・ほかの理由で描き直したときも、古い時刻を返さない）
  return Date.now();
}
