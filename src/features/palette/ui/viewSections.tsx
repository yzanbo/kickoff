// ⌘K の打ったときの画面の中のもの（ファイル・コミットなど）の節: 種類ごとの見出し（探す対象の名前・作業場所のチップ・注意）と、
// 名前の行と同じ点数の順の行（3 件 →「もっと見る」→「すべて表示」→ 見える所まで来たら描き足す。数は ./sectionModel.ts）
import { ChevronDown, ChevronsDown } from "lucide-react";
import type { ReactNode } from "react";
import { rankPaletteItems } from "./arrangeModel";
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

/** 節の下の行（選ぶと広げる。描き足す行は見える所まで来ても広げ、鍵を描いている数で変えて、描き足したあとの行がまた見張る） */
function expandRow(id: string, expand: SectionExpand, rest: number, shown: number, grow: () => void): PaletteItem {
  const common = { stay: true, pickLabel: "広げる", run: grow, hint: "" };
  if (expand === "more") return { ...common, key: `${id}-more`, label: "もっと見る", text: "もっと見る", hint: `あと ${rest} 件`, icon: <ChevronDown size={15} /> };
  const label = expand === "all" ? `すべて表示（あと ${rest} 件）` : `続きを表示（あと ${rest} 件）`;
  return { ...common, key: `${id}-${expand}-${shown}`, label, text: label, icon: <ChevronsDown size={15} />, ...(expand === "grow" ? { onNear: grow } : {}) };
}

/**
 * 節の行と見出し（heads は一覧の行の位置 → その行の前に置く見出し。start は節の前に並ぶ行の数）。当たる行のない節は出さない。
 * 最近開いたものにだけ出す行（recentOnly）は探さない
 */
export function viewSectionRows(
  sections: readonly ViewSectionInput[],
  query: string,
  { start, boost, sizeOf, onSize }: { start: number; boost: (item: PaletteItem) => number; sizeOf: (id: string) => SectionSize; onSize: (id: string, size: SectionSize) => void },
): { items: PaletteItem[]; heads: [number, ReactNode][] } {
  const items: PaletteItem[] = [];
  const heads: [number, ReactNode][] = [];
  for (const { id, label, section } of sections) {
    const ranked = rankPaletteItems(
      section.items.filter((i) => !i.recentOnly),
      query,
      boost,
    );
    if (ranked.length === 0) continue;
    heads.push([start + items.length, <SectionHead label={label} section={section} />]);
    const size = sizeOf(id);
    const slice = sectionSlice(ranked.length, size);
    items.push(...ranked.slice(0, slice.shown));
    if (slice.expand) items.push(expandRow(id, slice.expand, slice.rest, slice.shown, () => onSize(id, grownSize(size))));
  }
  return { items, heads };
}
