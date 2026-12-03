// Excel のセル 1 つを、表に描く文字・書き換えの欄の文字にし、書いた文字をセルの値に戻す（純粋な関数。セルは exceljs の Cell）
import type { Cell, CellValue } from "exceljs";
import { formatXlsxDate, formatXlsxNumber, generalNumber } from "./xlsxFormatModel";
import type { XlsxValueKind } from "./xlsxStyleModel";

/** 式の答え（exceljs が式のセルに持つ、Excel が最後に計算したときの値） */
type FormulaResult = number | string | boolean | Date | { error: string } | undefined;

/** 値が式か（式の文字と答え。共有の式も答えを持つ） */
function formulaOf(value: CellValue): { formula: string; result: FormulaResult } | null {
  if (value === null || typeof value !== "object" || value instanceof Date) return null;
  if ("formula" in value && typeof value.formula === "string") return { formula: value.formula, result: value.result };
  if ("sharedFormula" in value) return { formula: value.formula ?? value.sharedFormula, result: value.result };
  return null;
}

/** リッチテキスト・リンクの文字（リンクの文字がリッチテキストのこともある） */
function plainText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "richText" in value && Array.isArray(value.richText)) return value.richText.map((run: { text?: unknown }) => String(run.text ?? "")).join("");
  return "";
}

/** 式でない値を文字にする（数・日付はセルの表示形式で） */
function valueText(value: CellValue | FormulaResult, numFmt: string | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return formatXlsxNumber(value, numFmt);
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) return formatXlsxDate(value, numFmt);
  if ("error" in value) return String(value.error);
  if ("hyperlink" in value) return plainText(value.text);
  return plainText(value);
}

/** 値の種類（既定の寄せを決める） */
function kindOf(value: CellValue | FormulaResult): XlsxValueKind {
  if (typeof value === "number" || value instanceof Date) return "number";
  if (typeof value === "boolean" || (value && typeof value === "object" && "error" in value)) return "center";
  return "text";
}

/** 表に描くセル 1 つの中身 */
export interface XlsxCellText {
  text: string;
  kind: XlsxValueKind;
  /** 式（あれば。= を付けた形。書き換えさせず、乗せたときに見せる） */
  formula: string | null;
  /** 式の答えがない（まだ計算していないブック）。text は式そのもの */
  uncalculated: boolean;
}

/** セルを表に描く中身にする（式は Excel が最後に計算した答え。答えがなければ式そのもの） */
export function xlsxCellText(cell: Pick<Cell, "value" | "numFmt">): XlsxCellText {
  const formula = formulaOf(cell.value);
  if (!formula) return { text: valueText(cell.value, cell.numFmt), kind: kindOf(cell.value), formula: null, uncalculated: false };
  const shown = `=${formula.formula}`;
  if (formula.result === undefined) return { text: shown, kind: "text", formula: shown, uncalculated: true };
  return { text: valueText(formula.result, cell.numFmt), kind: kindOf(formula.result), formula: shown, uncalculated: false };
}

/** 書き換えられるセルか（式のセルは書き換えない。答えだけを書くと式が消えるため） */
export const isEditableXlsxCell = (cell: Pick<Cell, "value">): boolean => formulaOf(cell.value) === null;

/** 書き換えの欄に入れる文字（数は表示形式を付けない元の数・日付は表示の形・リッチテキストとリンクは文字だけ） */
export function xlsxEditText(cell: Pick<Cell, "value" | "numFmt">): string {
  const { value } = cell;
  if (typeof value === "number") return generalNumber(value);
  return valueText(value, cell.numFmt);
}

/** 全角の数・記号を半角にして読む（日本語の入力のまま打った数も数にする） */
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const GROUPED = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/;

/**
 * 書いた文字をセルの値にする: 空なら消す（null）、数として読めれば数（全角・桁区切りの , も読む）、ほかは文字のまま
 * （日付・真偽・百分率は文字のまま。表示形式が文字（@）のセルはいつも文字）
 */
export function xlsxInputValue(text: string, numFmt?: string): number | string | null {
  if (text === "") return null;
  if (numFmt === "@") return text;
  const normal = text.normalize("NFKC").trim();
  if (NUMBER.test(normal) || GROUPED.test(normal)) {
    const n = Number(normal.replaceAll(",", ""));
    if (Number.isFinite(n)) return n;
  }
  return text;
}

/**
 * セルを書いた文字で書き換える（書式はセルに残る）。書き換えの欄の文字から変わっていなければ何もしない。
 * リンクのセルは、文字ならリンクを残して文字だけ替える。式のセルは書き換えない。変えたか
 */
export function applyXlsxInput(cell: Cell, text: string): boolean {
  if (!isEditableXlsxCell(cell) || text === xlsxEditText(cell)) return false;
  const next = xlsxInputValue(text, cell.numFmt);
  const old = cell.value;
  if (typeof next === "string" && old && typeof old === "object" && "hyperlink" in old) cell.value = { ...old, text: next };
  else cell.value = next;
  return true;
}

/** 列の名前（1 → A、26 → Z、27 → AA） */
export function columnName(n: number): string {
  let name = "";
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
  return name;
}
