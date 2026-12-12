// ⌘K の画面の中のもの（ファイル・コミットなど）の節の数の計算（純粋）。節は種類ごとに 3 件 →「もっと見る」で 20 件 →「すべて表示」で全部
// （全部が長いときは、スクロールに合わせて SECTION_PAGE 件ずつ描き足す）。広げた状態は ⌘K を開いている間だけ覚える（開き直すと 3 件に戻る）。
// 続きを持ち主が読む節（GitHub の検索・CI の実行）は、まだ読んでいない続きがあれば「すべて表示」を出し、広げた数（sectionLimit）まで持ち主が読み足す

/** 画面の中のものを探し始める文字数（1 文字ではファイル・コミットが多く当たりすぎて、名前の行の下が埋まるため） */
export const VIEW_QUERY_MIN = 2;
export const SECTION_FEW = 3;
export const SECTION_MORE = 20;
/** 全部を出すとき、一度に描き足す数 */
export const SECTION_PAGE = 100;

/** 節の広さ（few: 3 件 / more: 20 件 / all: 全部。all の shown はいま描いている数） */
export type SectionSize = { kind: "few" } | { kind: "more" } | { kind: "all"; shown: number };

export const FEW_SIZE: SectionSize = { kind: "few" };

/** 節の下に置く行（more:「もっと見る」/ all:「すべて表示」/ grow: 見える所の手前まで来たら描き足す行） */
export type SectionExpand = "more" | "all" | "grow";

/** 画面の中のものを探す言葉（短ければ空 = 節を出さない。数えるのは前後の空白を除いた文字） */
export const viewQueryOf = (query: string): string => ([...query.trim()].length >= VIEW_QUERY_MIN ? query : "");

/** 節に出す数の上限（3 件・20 件・全部のときは描いている数。続きを持ち主が読む節は、この数まで読み足す） */
export const sectionLimit = (size: SectionSize): number => (size.kind === "few" ? SECTION_FEW : size.kind === "more" ? SECTION_MORE : size.shown);

/**
 * 節に出す数と、その下に置く行（残りがなければ null）・残りの数。unread はまだ読んでいない続きの数（数が分からなければ null・続きがなければ省く）で、
 * あれば読んだ行が尽きても下の行を出す（3 件より少なければ「もっと見る」を飛ばして「すべて表示」）。rest は分からなければ null
 */
export function sectionSlice(total: number, size: SectionSize, unread?: number | null): { shown: number; expand: SectionExpand | null; rest: number | null } {
  const shown = Math.min(total, sectionLimit(size));
  const loadedRest = total - shown;
  if (unread === undefined) return { shown, expand: loadedRest === 0 ? null : size.kind === "few" ? "more" : size.kind === "more" ? "all" : "grow", rest: loadedRest };
  const rest = unread === null ? null : loadedRest + unread;
  return { shown, expand: size.kind === "few" ? (loadedRest > 0 ? "more" : "all") : size.kind === "more" ? "all" : "grow", rest };
}

/** 節の下の行を選んだ（描き足す行は見える所の手前まで来た）あとの広さ */
export function grownSize(size: SectionSize, expand: SectionExpand): SectionSize {
  if (expand === "more") return { kind: "more" };
  if (expand === "all") return { kind: "all", shown: SECTION_MORE + SECTION_PAGE };
  return { kind: "all", shown: (size.kind === "all" ? size.shown : SECTION_MORE) + SECTION_PAGE };
}
