// 裏に回ったタブを休ませる（中身の重い部分を外してよいと知らせる）かの計算。
// 一度表示したタブは hidden で残すので、チャットのタブはサイドバーと連動して見た数だけ画面が溜まる。
// 休ませてよい種類（kind.rests）のタブは、最近表示した AWAKE_TABS 件より古くなったら休ませる（外すかの最後の判断と戻し方は種類の中身）
import { useState } from "react";

/** 休ませずに残すタブの数（パネルごと。表示中のタブも数に入る） */
export const AWAKE_TABS = 8;

/**
 * 表示した順（新しい順）を、いま表示しているタブ（shown。ペインの順）を先頭にして並べ直す。閉じたタブ（live にない）は落とす。
 * 変わらなければ同じ配列を返す（描いている間に state を直すので、同じなら直さない）
 */
export function touchRecent(recent: readonly string[], shown: readonly string[], live: ReadonlySet<string>): readonly string[] {
  const head = [...new Set(shown)].filter((key) => live.has(key));
  const next = [...head, ...recent.filter((key) => live.has(key) && !head.includes(key))];
  return next.length === recent.length && next.every((key, i) => key === recent[i]) ? recent : next;
}

/** 休ませるタブ: 休ませてよいタブ（rests）のうち、表示した順で limit 件より後ろのもの（いま表示しているタブは休ませない） */
export function restingTabs(recent: readonly string[], rests: (key: string) => boolean, shown: ReadonlySet<string>, limit = AWAKE_TABS): ReadonlySet<string> {
  const resting = new Set<string>();
  let rank = 0;
  for (const key of recent) {
    if (!rests(key)) continue;
    if (rank >= limit && !shown.has(key)) resting.add(key);
    rank++;
  }
  return resting;
}

/**
 * 欄の休ませるタブ: 表示した順を state に持ち（描いている間に、いま表示しているタブ shown を先頭へ寄せる）、休ませるタブのキーを返す。
 * live は欄のいまのタブ（閉じたタブは順から落とす）、rests はそのキーのタブを休ませてよいか（種類の rests）
 */
export function useRestingTabs(shown: readonly string[], live: ReadonlySet<string>, rests: (key: string) => boolean): ReadonlySet<string> {
  const [recent, setRecent] = useState<readonly string[]>([]);
  const next = touchRecent(recent, shown, live);
  if (next !== recent) setRecent(next);
  return restingTabs(next, rests, new Set(shown));
}
