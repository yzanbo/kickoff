// 名前で当たったものの並べ方（純粋）。⌘K の行と AI の探すツールが同じ決まりで並べる（照合は ./nameMatch.ts）。
// 違うのは並べる点数だけで、AI の探すツールは合い方の点数そのまま、⌘K は使い方の点数を足したものを渡す
import type { NameMatch } from "./nameMatch";

/** 並べる 1 つ（score は並べる点数。first は名前がぴったりのものどうしで先に置く印） */
export interface NameRank {
  match: NameMatch;
  score: number;
  first?: boolean;
}

/** 名前がぴったりのものを先に（ぴったりどうしは first を先に）、続けて点数の高い順。同じなら 0（そこから先は呼び手の順で決める） */
export function compareNameRank(a: NameRank, b: NameRank): number {
  const exact = Number(b.match.kind === "exact") - Number(a.match.kind === "exact");
  if (exact !== 0) return exact;
  if (a.match.kind === "exact") {
    const first = Number(b.first === true) - Number(a.first === true);
    if (first !== 0) return first;
  }
  return b.score - a.score;
}
