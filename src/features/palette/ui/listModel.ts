// ⌘K の一覧の組み立て（純粋）: 探す対象ごとに届いた行・節から、並べた行と見出し・届き直したか・読み込み中かを求める。
// 何も打たないときは最近開いたもの（./recentItems.tsx）とその下に見出しを持つ対象の行（./idleModel.ts）、
// 打ったときは名前の行（./arrangeModel.ts。合い方の順）→ 画面の中のものの節（./viewSections.tsx）→ 中の文の行。
// 選んでいる行だけが変わる描き直し（↑↓・ポインタ）では求め直さない（2 万件のファイルの照合を描くたびにしない。覚えるのは ./usePaletteState.ts）
import type { ReactNode } from "react";
import type { FoldCache } from "@shared/foundation/search/nameMatch";
import { arrangePaletteItems, type PaletteGroup } from "./arrangeModel";
import { idleRows, type IdleSection } from "./idleModel";
import type { PaletteItem } from "./paletteItem";
import { recentItems } from "./recentItems";
import { recentKey, usageBoosts, type PickEntry, type RecentEntry } from "./recentModel";
import { FEW_SIZE, type SectionSize } from "./sectionModel";
import type { FamilySource, PaletteSection, SourceRows } from "./sources";
import { viewSectionRows, type ViewSectionInput } from "./viewSections";

/** 対象ごとに届いた行か節と、それを作ったときの言葉（打った言葉を変えた 1 回目の描画では、まだ前の言葉の値を持っている。描く前に届き直す） */
export interface Reported {
  value: SourceRows;
  query: string;
}

export interface PaletteListInput {
  /** 探す対象（探す対象の順） */
  sources: readonly FamilySource[];
  /** ON のピルの対象（OFF の対象は、何も打たないときも出さない） */
  targets: readonly string[];
  query: string;
  /** 画面の中のものを探す言葉（短ければ空。./sectionModel.ts の viewQueryOf） */
  viewQuery: string;
  /** 対象の id → 届いた行か節 */
  reports: Readonly<Record<string, Reported>>;
  /** 中の文で見つかった行 */
  texts: readonly PaletteItem[];
  recents: readonly RecentEntry[];
  picks: readonly PickEntry[];
  /** 使い方の点数の時刻（ms。⌘K を開いたとき） */
  now: number;
  /** いま見ているものの鍵（最近開いたものから除く） */
  shown: readonly string[];
  /** 最近開いたものを「もっと見る」で広げたか */
  more: boolean;
  onMore: () => void;
  /** 節の id → 広さ（ないものは 3 件） */
  sizes: Readonly<Record<string, SectionSize>>;
  onSize: (id: string, size: SectionSize) => void;
  /** 照合の作り置き（⌘K を開いている間だけ持つ） */
  cache: FoldCache;
}

export interface PaletteList {
  items: PaletteItem[];
  /** 行の位置 → その行の前に置く見出し */
  heads: ReadonlyMap<number, ReactNode>;
  /** ON の名前の対象がすべていまの打った言葉で、画面の中の対象がすべていまの探す言葉で届き直したか（選ぶ行の決め方 ./selectionModel.ts が見る） */
  caughtUp: boolean;
  /** 読み込んでいる節がある（入力欄の右に回る印） */
  sectionsLoading: boolean;
}

const NO_ITEMS: readonly PaletteItem[] = [];
const NO_SECTION: PaletteSection = { items: NO_ITEMS };
/** 届いた名前の行（まだ届いていなければ空） */
const itemsOf = (r: Reported | undefined): readonly PaletteItem[] => (r && !("items" in r.value) ? r.value : NO_ITEMS);
/** 届いた節（まだ届いていなければ空） */
const sectionOf = (r: Reported | undefined): PaletteSection => (r && "items" in r.value ? r.value : NO_SECTION);

/** 一覧（打ったときは名前の行 → 画面の中のものの節 → 中の文の行。何も打たないときは最近開いたもの、その下に見出しを持つ対象の行） */
export function paletteList(input: PaletteListInput): PaletteList {
  const { sources, targets, query, viewQuery, reports } = input;
  const groups: PaletteGroup[] = [];
  const idle: IdleSection[] = [];
  const sections: ViewSectionInput[] = [];
  let caughtUp = true;
  for (const s of sources) {
    if (!targets.includes(s.id)) continue;
    const r = reports[s.id];
    if (s.family === "name") {
      const items = itemsOf(r);
      groups.push({ id: s.id, items });
      if (s.source.idleHeading !== undefined) idle.push({ id: s.id, heading: s.source.idleHeading, rows: items });
      caughtUp &&= r?.query === query;
    } else if (s.family === "inView") {
      sections.push({ id: s.id, label: s.label, section: sectionOf(r) });
      caughtUp &&= r?.query === viewQuery;
    }
  }
  const sectionsLoading = sections.some((s) => s.section.loading === true);
  const rows = query.trim() === "" ? idleList(input, groups, sections, idle) : typedList(input, groups, sections);
  return { ...rows, caughtUp, sectionsLoading };
}

/** 何も打たないとき: 最近開いたもの（持ち主の行から引く）、その下に見出しを持つ対象の行 */
function idleList({ recents, shown, more, onMore }: PaletteListInput, groups: readonly PaletteGroup[], sections: readonly ViewSectionInput[], idle: readonly IdleSection[]) {
  const recent = recentItems(recents, [...groups.flatMap((g) => g.items), ...sections.flatMap((s) => s.section.items)], { shown, more, onMore });
  return idleRows(recent, idle);
}

/** 打ったとき: 名前の行（最近開いたものにだけ出す行は除く）→ 画面の中のものの節 → 中の文の行 */
function typedList({ query, viewQuery, texts, recents, picks, now, sizes, onSize, cache }: PaletteListInput, groups: readonly PaletteGroup[], sections: readonly ViewSectionInput[]) {
  // 使い方の点数（打った言葉ごとに 1 回求めて、行は鍵で引く）
  const boosts = usageBoosts(recents, picks, query, now);
  const boost = (item: PaletteItem) => (item.recent ? (boosts.get(recentKey(item.recent)) ?? 0) : 0);
  const names = arrangePaletteItems(
    groups.map((g) => ({ ...g, items: g.items.filter((item) => !item.recentOnly) })),
    query,
    boost,
    cache,
  );
  const view = viewSectionRows(sections, viewQuery, { start: names.length, boost, sizeOf: (id) => sizes[id] ?? FEW_SIZE, onSize, cache });
  return { items: [...names, ...view.items, ...texts], heads: new Map(view.heads) };
}
