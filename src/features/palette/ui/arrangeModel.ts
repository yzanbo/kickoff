// ⌘K の打ったときの行の並べ方（純粋）。打った言葉との合い方（@shared/foundation/search/nameMatch）と使い方（./recentModel.ts の usageBoosts）を
// 合わせた点数の順に並べ、名前がぴったりの行は使い方によらず必ず先頭に置く。名前の行は探す対象（種類）の順でなく点数の順にするので、種類ごとに上限を置き、
// ある種類の行がほかの種類に押し出されて丸ごと消えないようにする。画面の中のもの（ファイル・コミットなど）は種類ごとの節の中を同じ点数で並べる（節は ./viewSections.tsx）。
// 一覧の並びは 名前の行 → 画面の中のものの節 → 中の文で見つかった行（組むのは ./usePaletteState.ts）。何も打たないときの行は ⌘K が最近開いたものから作る。
// cache は照合の作り置き（⌘K を開いている間だけ持つ。@shared/foundation/search/nameMatch の FoldCache）
import { nameMatcher, type FoldCache, type NameMatch, type NameMatchTarget } from "@shared/foundation/search/nameMatch";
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

/** 行ごとの照合の相手の作り置き（行は持ち主が作り直すまで同じものなので、2 万件のファイルでも打つたびに作り直さない） */
const targets = new WeakMap<PaletteItem, NameMatchTarget>();

/** 照合の相手（名前とほかの言い方は同じ重さ・右の薄い文と出さない手がかりは名前より低い） */
function targetOf(item: PaletteItem): NameMatchTarget {
  const made = targets.get(item);
  if (made) return made;
  const target = { names: item.aliases ? [item.text, ...item.aliases] : [item.text], extras: [...(item.hint ? [item.hint] : []), ...(item.extras ?? [])] };
  targets.set(item, target);
  return target;
}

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

/** 1 つの対象の行に点数を付けて並べる（当たらない行は除く。group は対象の順で、同じ点数なら前の対象の行が上） */
function scoreItems(items: readonly PaletteItem[], query: string, boost: (item: PaletteItem) => number, group: number, cache: FoldCache | undefined): Scored[] {
  const scored: Scored[] = [];
  const matchOf = nameMatcher(query, cache);
  items.forEach((item, index) => {
    const match = matchOf(targetOf(item));
    if (match) scored.push({ item, match, score: match.score + boost(item), group, index });
  });
  return scored.sort(compare);
}

/** 名前の行を並べる（groups は名前で探した行・boost は行ごとの使い方の点数。空の言葉なら行はない） */
export function arrangePaletteItems(groups: readonly PaletteGroup[], query: string, boost: (item: PaletteItem) => number = NO_BOOST, cache?: FoldCache): PaletteItem[] {
  const picked = groups.flatMap((g, group) => scoreItems(g.items, query, boost, group, cache).slice(0, GROUP_LIMIT));
  return picked.sort(compare).map((s) => s.item);
}

/** 画面の中のものの節 1 つの行を並べる（名前の行と同じ点数の順。当たらない行は除き、数は切らない。節に出す数は ./sectionModel.ts） */
export function rankPaletteItems(items: readonly PaletteItem[], query: string, boost: (item: PaletteItem) => number = NO_BOOST, cache?: FoldCache): PaletteItem[] {
  return scoreItems(items, query, boost, 0, cache).map((s) => s.item);
}

/** 打った言葉に当たる行の数（最近開いたものにだけ出す行は数えない。読んだ分の中で照合する節（CI の実行）の持ち主が、続きを読み足すかを決める） */
export function matchedCount(items: readonly PaletteItem[], query: string): number {
  const matchOf = nameMatcher(query);
  return items.reduce((n, item) => (!item.recentOnly && matchOf(targetOf(item)) ? n + 1 : n), 0);
}

/**
 * 画面の中のものの節 1 つの行: 照合した行を点数の順に、その下に持ち主がほかで見つけた行（foundOutside。GitHub の検索）を届いた順に
 * （あとから届いても上の行を動かさない）。同じ鍵の行が照合で当たっていれば照合した行のほうを出す。最近開いたものにだけ出す行は除く
 */
export function sectionRows(items: readonly PaletteItem[], query: string, boost: (item: PaletteItem) => number = NO_BOOST, cache?: FoldCache): PaletteItem[] {
  const ranked = rankPaletteItems(
    items.filter((i) => !i.recentOnly && !i.foundOutside),
    query,
    boost,
    cache,
  );
  const matched = new Set(ranked.map((i) => i.key));
  return [...ranked, ...items.filter((i) => i.foundOutside === true && !i.recentOnly && !matched.has(i.key))];
}
