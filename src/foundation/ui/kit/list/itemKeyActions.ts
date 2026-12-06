// 一覧の物（木の行・一覧の行・カード）のキーで、機能の部品が同じ形で受けるもの（宣言は kit/keys の itemKeys と、機能の選ぶのをやめるキー）。
// 複数選択の useMultiSelect（hooks/）の隣に置かないのは、commands が hooks を読むので、hooks から commands を読むと兄弟のフォルダが循環するため
import { matchKeyOf, type KeyEntry } from "@/foundation/ui/commands";
import { itemKeys } from "@/foundation/ui/kit/keys";
import type { KeyInput } from "@/foundation/ui/lib/keys";

/** 名前を変えられない一覧の物を開くキーか（開くキーと、名前を変えるキーのどちらでも開く。変換中のキーは合わない） */
export const opensItem = (e: KeyInput): boolean => matchKeyOf(e, itemKeys.open) || matchKeyOf(e, itemKeys.rename);

/** 選ぶのをやめるキー（機能の宣言）で、選んだものを外す（選んでいなければ止めずに、パネルを閉じるキーなどのほかの受け手に渡す） */
export function clearPicksOnKey(e: KeyInput & { preventDefault(): void }, entry: KeyEntry, picks: { selected: readonly unknown[]; clear(): void }): void {
  if (picks.selected.length === 0 || !matchKeyOf(e, entry)) return;
  e.preventDefault();
  picks.clear();
}
