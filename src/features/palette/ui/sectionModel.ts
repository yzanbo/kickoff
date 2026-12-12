// ⌘K の画面の中のもの（ファイル・コミットなど）の節の数の計算（純粋）。節は種類ごとに 3 件 →「もっと見る」で 20 件 →「すべて表示」で全部
// （全部が長いときは、スクロールに合わせて SECTION_PAGE 件ずつ描き足す）。広げた状態は ⌘K を開いている間だけ覚える（開き直すと 3 件に戻る）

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

/** 節に出す数と、その下に置く行（残りがなければ null）・残りの数 */
export function sectionSlice(total: number, size: SectionSize): { shown: number; expand: SectionExpand | null; rest: number } {
  const limit = size.kind === "few" ? SECTION_FEW : size.kind === "more" ? SECTION_MORE : size.shown;
  const shown = Math.min(total, limit);
  const rest = total - shown;
  if (rest === 0) return { shown, expand: null, rest };
  return { shown, expand: size.kind === "few" ? "more" : size.kind === "more" ? "all" : "grow", rest };
}

/** 節の下の行を選んだ（描き足す行は見える所の手前まで来た）あとの広さ */
export function grownSize(size: SectionSize): SectionSize {
  if (size.kind === "few") return { kind: "more" };
  if (size.kind === "more") return { kind: "all", shown: SECTION_MORE + SECTION_PAGE };
  return { kind: "all", shown: size.shown + SECTION_PAGE };
}
