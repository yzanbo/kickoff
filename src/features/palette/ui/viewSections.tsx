// ⌘K の打ったときの画面の中のもの（ファイル・コミットなど）の節: 種類ごとの見出し（探す対象の名前・作業場所のチップ・注意）と、
// 名前の行と同じ点数の順の行（3 件 →「もっと見る」→「すべて表示」→ 見える所まで来たら描き足す。数は ./sectionModel.ts）。
// 持ち主がほかで見つけた行（foundOutside。GitHub の検索）は、照合した行の下に届いた順で足す（あとから届いても上の行を動かさない）
import { ChevronDown, ChevronsDown } from "lucide-react";
import type { ReactNode } from "react";
import type { FoldCache } from "@shared/foundation/search/nameMatch";
import { sectionRows } from "./arrangeModel";
import type { PaletteItem } from "./paletteItem";
import { grownSize, sectionSlice, type SectionExpand, type SectionSize } from "./sectionModel";
import type { PaletteSection } from "./sources";

/** 節 1 つの元（並びは探す対象の順） */
export interface ViewSectionInput {
  id: string;
  label: string;
  section: PaletteSection;
}

/** 節の見出し（探す対象の名前と、探している作業場所のチップ・注意） */
function SectionHead({ label, section }: { label: string; section: PaletteSection }) {
  return (
    <span className="palette-section-head">
      {label}
      {section.chip}
      {section.note && <span className="palette-section-note">{section.note}</span>}
    </span>
  );
}

/** 残りの数の文（rest が null = 持ち主がまだ読んでいない続きの数が分からない。loaded は読んだ行の残り） */
const restText = (rest: number | null, loaded: number): string | null => (rest !== null ? `あと ${rest} 件` : loaded > 0 ? `あと ${loaded} 件以上` : null);

/**
 * 節の下の行（選ぶと広げる。描き足す行は見える所まで来ても広げ、鍵を描いている数で変えて、描き足したあとの行がまた見張る。
 * 続きを持ち主が読む節では、見えている間は続きを読み足し続ける）
 */
function expandRow(id: string, expand: SectionExpand, rest: string | null, shown: number, grow: () => void): PaletteItem {
  const common = { stay: true, pickLabel: "広げる", run: grow, hint: "" };
  if (expand === "more") return { ...common, key: `${id}-more`, label: "もっと見る", text: "もっと見る", hint: rest ?? "", icon: <ChevronDown size={15} /> };
  const label = expand === "all" ? `すべて表示（${rest ?? "続きを読む"}）` : rest ? `続きを表示（${rest}）` : "続きを読む";
  return { ...common, key: `${id}-${expand}-${shown}`, label, text: label, icon: <ChevronsDown size={15} />, ...(expand === "grow" ? { onNear: grow } : {}) };
}

/**
 * 節の行と見出し（heads は一覧の行の位置 → その行の前に置く見出し。start は節の前に並ぶ行の数。cache は照合の作り置き）。当たる行のない節は出さない
 * （まだ読んでいない続きがあっても）。最近開いたものにだけ出す行（recentRows）は探さない
 */
export function viewSectionRows(
  sections: readonly ViewSectionInput[],
  query: string,
  { start, boost, sizeOf, onSize, cache }: { start: number; boost: (item: PaletteItem) => number; sizeOf: (id: string) => SectionSize; onSize: (id: string, size: SectionSize) => void; cache?: FoldCache },
): { items: PaletteItem[]; heads: [number, ReactNode][] } {
  const items: PaletteItem[] = [];
  const heads: [number, ReactNode][] = [];
  for (const { id, label, section } of sections) {
    const rows = sectionRows(section.items, query, boost, cache);
    if (rows.length === 0) continue;
    heads.push([start + items.length, <SectionHead label={label} section={section} />]);
    const size = sizeOf(id);
    const slice = sectionSlice(rows.length, size, section.unread);
    items.push(...rows.slice(0, slice.shown));
    const expand = slice.expand;
    if (expand) items.push(expandRow(id, expand, restText(slice.rest, rows.length - slice.shown), slice.shown, () => onSize(id, grownSize(size, expand))));
  }
  return { items, heads };
}
