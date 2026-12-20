// ボードの店: 描いているボードのモデルの登録先（ウィンドウに 1 つ。キーはボードの開閉を覚える場所 board:<欄のキー>）。
// モデルは描いた直後（useLayoutEffect）に置き、範囲の選択は押したときにだけ読む（購読して描き直さない）
import { readFold } from "@/foundation/ui/hooks/useFold";
import { createRegistry } from "@/foundation/ui/store/registry";
import type { BoardModel } from "./boardModel";
import { boardRangeOrder } from "./boardRangeModel";

/** 描いているボードのモデル（useShownBoard が置く） */
export const boardModels = createRegistry<string, BoardModel>();

/** 範囲の並び（描く順のチャットの ID。閉じたレーン・閉じたアーカイブ済みの中は除く）。描いていなければ空 */
export function boardRange(place: string): number[] {
  const model = boardModels.get(place);
  return model ? boardRangeOrder(model, (key) => readFold(place, key)) : [];
}
