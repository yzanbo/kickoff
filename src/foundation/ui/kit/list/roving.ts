// 次・前のキーで位置を動かす決まり（純粋。hook の useRovingList・サイドバーの行の並び・パネルの次・前のタブなどが同じ決まりで動く）
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import type { KeyInput } from "@/foundation/ui/lib/keys";

/**
 * 次・前のキーで位置を 1 つ動かす。候補・メニュー・選ぶ欄で同じ決まり: 端では回り込む（最後の次は先頭、先頭から戻ると最後。
 * macOS のメニューと同じ）。まだ選んでいなければ（index が範囲の外）、次で先頭・前で最後。候補がなければ -1。
 * wrap: false は端で止まる（選ぶものに足すキー。回り込むと離れた 2 か所が選ばれるため。Finder と同じ）
 */
export function stepIndex(index: number, step: 1 | -1, count: number, wrap = true): number {
  if (count <= 0) return -1;
  if (index < 0 || index >= count) return step > 0 ? 0 : count - 1;
  return wrap ? (index + step + count) % count : Math.min(Math.max(index + step, 0), count - 1);
}

/**
 * 並び order の中で current の次・前のもの（stepIndex と同じ決まり。current が並びになければ次で先頭・前で最後）。
 * 動く先がない（並びが空・current しかない）なら null（同じものを開き直さない。パネルの次・前のタブ・次・前のチャットを開く）
 */
export function stepItem<T>(order: readonly T[], current: T | null, step: 1 | -1): T | null {
  const at = current === null ? -1 : order.indexOf(current);
  if (order.length === 0 || (at >= 0 && order.length === 1)) return null;
  return order[stepIndex(at, step, order.length)];
}

/** 位置を動かすキー（次・前の宣言。メニューは kit/keys の menuKeys、横の組は tabsKeys など） */
export interface RovingKeys {
  next: KeyEntry;
  previous: KeyEntry;
}

/** 押したキーが位置を動かす向き（動かさないキー・日本語入力の変換中のキーは null） */
export function rovingStep(e: KeyInput, keys: RovingKeys): 1 | -1 | null {
  return matchKeyOf(e, keys.next) ? 1 : matchKeyOf(e, keys.previous) ? -1 : null;
}
