// ⌘K の打ったときの行の並べ方（純粋）。打った言葉との合い方（@shared/foundation/search/nameMatch）と使い方（./recentModel.ts の usageBoost）を
// 合わせた点数の順に並べ、名前がぴったりの行は使い方によらず必ず先頭に置く。探す対象（種類）の順でなく点数の順にするので、種類ごとに上限を置き、
// ある種類の行がほかの種類に押し出されて丸ごと消えないようにする。中の文で見つかった行は、名前で見つかった行の下。何も打たないときの行は ⌘K が最近開いたものから作る
import { matchName, type NameMatch, type NameMatchTarget } from "@shared/foundation/search/nameMatch";
import type { PaletteItem } from "./paletteItem";

/** 名前で探す対象 1 つの行（並びは対象の順。同じ点数なら前の対象・前の行が上） */
export interface PaletteGroup {
  id: string;
  items: readonly PaletteItem[];
}

/** 探す対象ごとに出す行の数（対象ごとに数えるので、ほかの対象の行が切れない） */
export const GROUP_LIMIT = 50;

interface Scored {
  item: PaletteItem;
  match: NameMatch;
  /** 合い方の点数と使い方の点数の和 */
  score: number;
  group: number;
  index: number;
}

/** 照合の相手（名前とほかの言い方は同じ重さ・右の薄い文と出さない手がかりは名前より低い） */
const targetOf = (item: PaletteItem): NameMatchTarget => ({
  names: item.aliases ? [item.text, ...item.aliases] : [item.text],
  extras: [...(item.hint ? [item.hint] : []), ...(item.extras ?? [])],
});

/** ぴったりを先に（ぴったりどうしは exactFirst の行を先に）、続けて点数の高い順、同じなら対象の順・行の順 */
function compare(a: Scored, b: Scored): number {
  const exact = Number(b.match.kind === "exact") - Number(a.match.kind === "exact");
  if (exact !== 0) return exact;
  if (a.match.kind === "exact") {
    const first = Number(b.item.exactFirst === true) - Number(a.item.exactFirst === true);
    if (first !== 0) return first;
  }
  if (a.score !== b.score) return b.score - a.score;
  return a.group - b.group || a.index - b.index;
}

const NO_BOOST = () => 0;

/** ⌘K の行を並べる（groups は名前で探した行・text は中の文で見つかった行・boost は行ごとの使い方の点数。空の言葉なら名前の行はない） */
export function arrangePaletteItems(groups: readonly PaletteGroup[], text: readonly PaletteItem[], query: string, boost: (item: PaletteItem) => number = NO_BOOST): PaletteItem[] {
  const picked: Scored[] = [];
  groups.forEach((g, group) => {
    const scored: Scored[] = [];
    g.items.forEach((item, index) => {
      const match = matchName(query, targetOf(item));
      if (match) scored.push({ item, match, score: match.score + boost(item), group, index });
    });
    picked.push(...scored.sort(compare).slice(0, GROUP_LIMIT));
  });
  return [...picked.sort(compare).map((s) => s.item), ...text];
}
