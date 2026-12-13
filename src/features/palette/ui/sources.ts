// ⌘K の探す対象（持ち主の機能が ui/contributes.ts で paletteSources.item({…}) を出す）。行の並べ方は ./arrangeModel.ts・画面の中のものの節は ./viewSections.tsx
import type { ReactNode } from "react";
import { definePoint } from "@/foundation/ui/points";
import type { PaletteItem } from "./paletteItem";

interface PaletteSourceBase {
  id: string;
  /** ピルの名前 */
  label: string;
  /** 順（ピルの行の中の順・同じ点数の行の順）。名前の仲間は 10〜99・画面の中は 100〜299・中の文は 300〜 */
  order: number;
  /** 初めから ON にするか（覚えた値がないとき。あとから増えたピルも、覚えた値を変えずにこの値で足す） */
  byDefault?: boolean;
}

/** 名前で探す対象: 行を返す hook（enabled の間だけ読み込む。query は「何か入力したときだけ出す行」に使い、絞り込みは ⌘K がする）。ピルの仲間は名前 */
export interface PaletteNamedSource extends PaletteSourceBase {
  /** 何も打たないとき、最近開いたものの下にこの見出しで行を並べる（画面の「このプロジェクトの画面」。items の行だけ） */
  idleHeading?: string;
  useItems(enabled: boolean, query: string): PaletteRows;
}

/** 探す対象 1 つの行 */
export interface PaletteRows {
  /** 探す行（ツールパネルの作業場所のものなど） */
  items: readonly PaletteItem[];
  /**
   * 何も打たないときの「最近開いたもの」にだけ出す行（ほかの作業場所・プロジェクトのもの・「全〇〇」の画面。打ったときの結果と、
   * 見出しの下の並びには出さない）。最近開いたものの行は items → recentRows の順に引き、同じものはあとの行が勝つ
   */
  recentRows?: readonly PaletteItem[];
}

/** 画面の中のものの節 1 つ（見出しは探す対象の名前） */
export interface PaletteSection extends PaletteRows {
  /** 見出しの右のチップ（探している作業場所） */
  chip?: ReactNode;
  /** まだ読み込んでいる（見出しの右に回る印） */
  loading?: boolean;
  /** 見出しの右の注意（上限で止まったなど） */
  note?: string;
  /**
   * まだ読んでいない続き（GitHub の検索・CI の実行。数が分からなければ null・続きがなければ省く）。あれば「すべて表示」を出し、
   * 広げると useSection の wanted が増えるので、持ち主がそこまで続きを読む
   */
  unread?: number | null;
}

/** 空の行・節（OFF の間・探す所がないときに返す。いつも同じ値なので、⌘K が受け直さない） */
export const EMPTY_ROWS: PaletteSection = { items: [] };

/**
 * 画面の中のもので探す対象（ファイル・コミットなど）: 節を返す hook（enabled の間だけ読み込む）。打った言葉が 2 文字以上のときだけ、名前の行の下に
 * 種類ごとの見出しを付けて出す（query はそれより短ければ空。サーバーに聞く対象は空なら聞かない。絞り込みと点数は ⌘K がする）。
 * wanted は節に出したい数（3 件・20 件・すべて表示で描いている数）で、続きを持ち主が読む対象（unread を返すもの）だけが使う。
 * 何も打たないときは、最近開いたものの行を引くのに使う。ピルの仲間は画面の中。
 * 返す節は中身が変わったときだけ別の値にする（描くたびに作り直すと ⌘K が描き直し続ける。useQuery の結果の組は描くたびに変わるので、data などの値だけを使う）
 */
export interface PaletteViewSource extends PaletteSourceBase {
  useSection(enabled: boolean, query: string, wanted: number): PaletteSection;
}

/** 中身の文で探す対象: 入力が止まってから探す（古い入力の結果は捨てる。失敗は 0 件）。ピルの仲間は中の文 */
export interface PaletteTextSource extends PaletteSourceBase {
  search(query: string): Promise<readonly PaletteItem[]>;
}

export type PaletteSource = PaletteNamedSource | PaletteViewSource | PaletteTextSource;

/** ⌘K の探す対象（key は id） */
export const paletteSources = definePoint<PaletteSource>("paletteSources", { key: (s) => s.id, order: (a, b) => a.order - b.order });

/** 仲間を付けた探す対象（family を見れば source の形が分かる。ピルの元 PillSource にもなる） */
export type FamilySource = Pick<PaletteSourceBase, "id" | "label" | "byDefault"> &
  ({ family: "name"; source: PaletteNamedSource } | { family: "inView"; source: PaletteViewSource } | { family: "text"; source: PaletteTextSource });

/** 探す対象に仲間を付ける（仲間は形で決まる。形で見分けるのはここだけ） */
export function withFamily(s: PaletteSource): FamilySource {
  const base = { id: s.id, label: s.label, byDefault: s.byDefault };
  if ("search" in s) return { ...base, family: "text", source: s };
  if ("useSection" in s) return { ...base, family: "inView", source: s };
  return { ...base, family: "name", source: s };
}

/** 対象 1 つから読んだもの（名前の仲間は行だけで、節の見出しの欄は持たない） */
export type SourceRows = PaletteSection;

/**
 * 名前の行か、画面の中のものの節を読む（対象ごとの部品が 1 つずつ呼ぶ。部品の対象と仲間は ⌘K を開いている間は変わらないので、
 * 部品ごとに呼ぶ hook はいつも同じ）。部品の中で source の hook を直に呼ぶと、React Compiler が「描くたびに変わりうる hook」として
 * 部品の最適化を外すので、ここで呼ぶ
 */
export function useSourceRows(s: Extract<FamilySource, { family: "name" | "inView" }>, enabled: boolean, query: string, wanted: number): SourceRows {
  return s.family === "name" ? s.source.useItems(enabled, query) : s.source.useSection(enabled, query, wanted);
}
