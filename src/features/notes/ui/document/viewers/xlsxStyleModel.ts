// Excel のセルの見た目（太字・斜体・打ち消し・文字の色・塗り・寄せ）を、表のセルの style にする（純粋な関数）。
// 色は ARGB（"FFRRGGBB"）と、テーマの色（既定の Office のテーマ。ブックのテーマは読まない）と明るさの調整（tint）を読む
import type { Alignment, Fill, Font } from "exceljs";

/** セルの色（exceljs の型にない tint も実物には入る） */
interface ColorLike {
  argb?: string;
  theme?: number;
  tint?: number;
}

/** 表のセルに当てる style（React の style にそのまま渡せる形） */
export interface XlsxCellStyle {
  fontWeight?: "bold";
  fontStyle?: "italic";
  textDecoration?: "line-through";
  color?: string;
  backgroundColor?: string;
  textAlign?: "left" | "center" | "right" | "justify";
  verticalAlign?: "top" | "middle" | "bottom";
}

/** 値の種類ごとの既定の寄せ（Excel の「標準」と同じく、数と日付は右・真偽とエラーは真ん中・文字は左） */
export type XlsxValueKind = "text" | "number" | "center";

/**
 * 既定の Office のテーマの色（SpreadsheetML の theme の番号の順: 0 = 背景 1・1 = 文字 1・2 = 背景 2・3 = 文字 2・4〜9 = アクセント 1〜6・10・11 = リンク）。
 * ブックが持つテーマ（xl/theme）は読まない（色が少し違っても読めるため）
 */
const THEME_COLORS = ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72"];

const HORIZONTAL: Partial<Record<Alignment["horizontal"], XlsxCellStyle["textAlign"]>> = {
  left: "left",
  center: "center",
  centerContinuous: "center",
  right: "right",
  justify: "justify",
  distributed: "justify",
  fill: "left",
};
const VERTICAL: Partial<Record<Alignment["vertical"], XlsxCellStyle["verticalAlign"]>> = { top: "top", middle: "middle", bottom: "bottom" };
const DEFAULT_ALIGN: Record<XlsxValueKind, XlsxCellStyle["textAlign"]> = { text: undefined, number: "right", center: "center" };

/** RGB を明るさの調整（tint。負なら暗く、正なら明るく）で変える（HSL の明るさを動かす。Excel と同じ考え方） */
function applyTint(hex: string, tint: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((((h % 6) + 6) % 6) % 2 - 1));
  const m = l - c / 2;
  const sector = Math.floor((((h % 6) + 6) % 6));
  const [r1, g1, b1] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][sector] ?? [0, 0, 0];
  return [r1, g1, b1].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** セルの色を CSS の色（#RRGGBB）にする。読めない色（番号の古い色・テーマの外）は null */
export function xlsxColor(color: ColorLike | undefined): string | null {
  if (!color) return null;
  let hex: string | null = null;
  // ARGB の頭の 2 桁（透明さ）は Excel も見ないので捨てる
  if (typeof color.argb === "string" && /^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color.argb)) hex = color.argb.slice(-6).toUpperCase();
  else if (typeof color.theme === "number") hex = THEME_COLORS[color.theme] ?? null;
  if (hex === null) return null;
  return `#${color.tint ? applyTint(hex, color.tint) : hex}`;
}

/** 文字の既定の色（黒・白・テーマの文字 1 / 背景 1）。塗りのないセルでは画面のテーマの文字の色に任せる（暗い画面でも読めるように） */
function isAutoTextColor(color: ColorLike | undefined, css: string | null): boolean {
  if (css === null) return true;
  if (typeof color?.theme === "number" && color.theme <= 1 && !color.tint) return true;
  return css === "#000000" || css === "#FFFFFF";
}

/** 塗りの色（ベタ塗りは前景の色、模様は前景か背景の色、グラデーションは最初の色。塗りなしは null） */
function fillColor(fill: Fill | undefined): string | null {
  if (!fill) return null;
  if (fill.type === "gradient") return xlsxColor(fill.stops[0]?.color);
  if (fill.pattern === "none") return null;
  return xlsxColor(fill.fgColor) ?? (fill.pattern === "solid" ? null : xlsxColor(fill.bgColor));
}

/**
 * セルの見た目を style にする（何もなければ null）。塗りのあるセルは、文字の色の指定がなければ黒にする（Excel の白地に合わせた塗りの上で読めるように）。
 * 下線は使わない決まりなので出さない（打ち消し線は出す）
 */
export function xlsxCellStyle(cell: { font?: Partial<Font>; fill?: Fill; alignment?: Partial<Alignment> }, kind: XlsxValueKind): XlsxCellStyle | null {
  const style: XlsxCellStyle = {};
  const { font, alignment } = cell;
  if (font?.bold) style.fontWeight = "bold";
  if (font?.italic) style.fontStyle = "italic";
  if (font?.strike) style.textDecoration = "line-through";
  const background = fillColor(cell.fill);
  const text = xlsxColor(font?.color);
  if (background) {
    style.backgroundColor = background;
    style.color = text ?? "#000000";
  } else if (!isAutoTextColor(font?.color, text) && text) style.color = text;
  const align = (alignment?.horizontal && HORIZONTAL[alignment.horizontal]) ?? DEFAULT_ALIGN[kind];
  if (align) style.textAlign = align;
  const vertical = alignment?.vertical && VERTICAL[alignment.vertical];
  if (vertical) style.verticalAlign = vertical;
  return Object.keys(style).length > 0 ? style : null;
}
