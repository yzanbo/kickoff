// ⌘K の何も打たないときの並び（純粋）: 最近開いたもの、その下に見出しを持つ探す対象の行（画面の「このプロジェクトの画面」）
import type { PaletteItem } from "./paletteItem";

/** 見出しを持つ探す対象 1 つの行（rows は持ち主の行の全部。recentOnly の行を除くのはここ） */
export interface IdleSection {
  id: string;
  heading: string;
  rows: readonly PaletteItem[];
}

/** 何も打たないときの行と見出し（heads は行の位置 → その行の前に置く見出し） */
export interface IdleRows {
  items: PaletteItem[];
  heads: ReadonlyMap<number, string>;
}

export const RECENT_HEADING = "最近開いたもの";

/**
 * 何も打たないときの行（最近開いたもの、その下に見出しごとの行）。最近開いたものと同じ行が見出しの下にあっても両方に出す
 * （見出しの下はいつも同じ位置にあるほうが覚えやすいため。鍵が重ならないよう、見出しの下の行の鍵には探す対象の頭を付ける）。行のない見出しは出さない
 */
export function idleRows(recent: readonly PaletteItem[], sections: readonly IdleSection[]): IdleRows {
  const items: PaletteItem[] = [...recent];
  const heads = new Map<number, string>();
  if (recent.length > 0) heads.set(0, RECENT_HEADING);
  for (const section of sections) {
    const rows = section.rows.filter((r) => !r.recentOnly);
    if (rows.length === 0) continue;
    heads.set(items.length, section.heading);
    items.push(...rows.map((r) => ({ ...r, key: `${section.id}-idle-${r.key}` })));
  }
  return { items, heads };
}
