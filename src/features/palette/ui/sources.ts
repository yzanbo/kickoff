// ⌘K の探す対象（持ち主の機能が ui/contributes.ts で paletteSources.item({…}) を出す）。行の並べ方は ./arrangeModel.ts
import { definePoint } from "@/foundation/ui/points";
import type { PaletteItem } from "./paletteItem";
import type { PaletteFamily } from "./pillModel";

interface PaletteSourceBase {
  id: string;
  /** ピルの名前 */
  label: string;
  /** 順（ピルの行の中の順・同じ点数の行の順）。名前の仲間は 10〜99・画面の中は 100〜299・中の文は 300〜 */
  order: number;
  /** 初めから ON にするか（覚えた値がないとき。あとから増えたピルも、覚えた値を変えずにこの値で足す） */
  byDefault?: boolean;
}

/** 名前で探す対象: 行の一覧を返す hook（enabled の間だけ読み込む。query は「何か入力したときだけ出す行」に使い、絞り込みは ⌘K がする） */
export interface PaletteNamedSource extends PaletteSourceBase {
  /** ピルの仲間（省けば名前。ファイル・コミットなど画面の中のものは inView） */
  family?: Exclude<PaletteFamily, "text">;
  /** 何も打たないとき、最近開いたものの下にこの見出しで行を並べる（画面の「このプロジェクトの画面」。recentOnly の行は除く） */
  idleHeading?: string;
  useItems(enabled: boolean, query: string): readonly PaletteItem[];
}

/** 中身の文で探す対象: 入力が止まってから探す（古い入力の結果は捨てる。失敗は 0 件）。ピルの仲間は中の文 */
export interface PaletteTextSource extends PaletteSourceBase {
  search(query: string): Promise<readonly PaletteItem[]>;
}

export type PaletteSource = PaletteNamedSource | PaletteTextSource;

/** 探す対象のピルの仲間 */
export const familyOf = (s: PaletteSource): PaletteFamily => ("search" in s ? "text" : (s.family ?? "name"));

/** ⌘K の探す対象（key は id） */
export const paletteSources = definePoint<PaletteSource>("paletteSources", { key: (s) => s.id, order: (a, b) => a.order - b.order });

/** 名前で探す対象の hook（id で引く。対象ごとの部品が 1 つずつ呼ぶ。登録は起動で 1 回なので、同じ id はいつも同じ hook） */
export function useNamedSourceItems(id: string, enabled: boolean, query: string): readonly PaletteItem[] {
  const source = paletteSources.items().find((s): s is PaletteNamedSource => s.id === id && "useItems" in s);
  if (!source) throw new Error(`⌘K の探す対象 ${id} がありません`);
  return source.useItems(enabled, query);
}
