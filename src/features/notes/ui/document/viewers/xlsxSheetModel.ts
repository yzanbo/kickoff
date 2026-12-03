// Excel のシートを欄の中の表にする（純粋な関数。シートは exceljs の Worksheet）: 出す行・列の上限・結合したセル・列の幅・
// セル 1 つの描き直しと、保存すると消える部品（グラフ・マクロなど）の見分け
import type { Cell, Workbook, Worksheet } from "exceljs";
import { isEditableXlsxCell, xlsxCellText, type XlsxCellText } from "./xlsxCellModel";
import { xlsxCellStyle, type XlsxCellStyle } from "./xlsxStyleModel";
import { TABLE_MAX_COLUMNS, tableRowLimit } from "./tableLimits";

/** 表に描くセル 1 つ（結合したセルは左上のセルが行・列をまたぐ） */
export interface XlsxCellView extends XlsxCellText {
  style: XlsxCellStyle | null;
  editable: boolean;
  rowSpan: number;
  colSpan: number;
}

/** 表の行（cells の null は、結合で左上のセルに隠れたセル） */
export interface XlsxRowView {
  number: number;
  cells: (XlsxCellView | null)[];
}

export interface XlsxSheetView {
  /** 出す列の数 */
  columns: number;
  /** 列の幅（Excel の幅 = 標準の文字の数。決めていない列は null） */
  widths: (number | null)[];
  rows: XlsxRowView[];
  /** 上限で切って、出していない行・列がある */
  rowsCut: boolean;
  columnsCut: boolean;
  /** シートの最後の行の番号（行を足すときはこの下。空のシートは 0） */
  lastRow: number;
}

/** 中身も書式もないセル */
const EMPTY_CELL: XlsxCellView = { text: "", kind: "text", formula: null, uncalculated: false, style: null, editable: true, rowSpan: 1, colSpan: 1 };

/** セル 1 つの描く中身（結合の広がりは呼ぶ側が渡す） */
function cellView(cell: Cell | undefined, rowSpan = 1, colSpan = 1): XlsxCellView {
  if (!cell) return rowSpan === 1 && colSpan === 1 ? EMPTY_CELL : { ...EMPTY_CELL, rowSpan, colSpan };
  const text = xlsxCellText(cell);
  return { ...text, style: xlsxCellStyle(cell, text.kind), editable: isEditableXlsxCell(cell), rowSpan, colSpan };
}

/** 結合で隠れたセルか（左上のセル（master）が自分でない） */
const isCovered = (cell: Cell | undefined): boolean => Boolean(cell?.isMerged && cell.master.address !== cell.address);
/** そのセルが master の結合の中か */
const inMerge = (ws: Worksheet, r: number, c: number, master: string): boolean => {
  const cell = ws.findCell(r, c);
  return Boolean(cell?.isMerged && cell.master.address === master);
};

/**
 * シートを表にする。出すのは行 2,000・列 200・セル 40,000 まで（CSV の表と同じ上限。超えた分は Excel で見てもらう）。空のシートも 1 つのセルは出す（書けるように）。
 * セルを作らない読み方（findCell）だけを使う（読むだけでブックにセルを足さない）
 */
export function xlsxSheetView(ws: Worksheet): XlsxSheetView {
  const lastRow = ws.rowCount;
  const width = Math.max(ws.columnCount, 1);
  const columns = Math.min(width, TABLE_MAX_COLUMNS);
  const rowLimit = tableRowLimit(columns);
  const shown = Math.max(Math.min(lastRow, rowLimit), 1);
  const covered = new Set<string>();
  const rows: XlsxRowView[] = [];
  for (let r = 1; r <= shown; r++) {
    const row = ws.findRow(r);
    const cells: (XlsxCellView | null)[] = [];
    for (let c = 1; c <= columns; c++) {
      const cell = row?.findCell(c);
      if (covered.has(`${r}:${c}`) || isCovered(cell)) {
        cells.push(null);
        continue;
      }
      if (!cell?.isMerged) {
        cells.push(cellView(cell));
        continue;
      }
      // 結合の広がり（出す範囲の中まで）を数え、隠れるセルを覚える
      let colSpan = 1;
      while (c + colSpan <= columns && inMerge(ws, r, c + colSpan, cell.address)) colSpan++;
      let rowSpan = 1;
      while (r + rowSpan <= shown && inMerge(ws, r + rowSpan, c, cell.address)) rowSpan++;
      for (let dr = 0; dr < rowSpan; dr++) for (let dc = 0; dc < colSpan; dc++) if (dr || dc) covered.add(`${r + dr}:${c + dc}`);
      cells.push(cellView(cell, rowSpan, colSpan));
    }
    rows.push({ number: r, cells });
  }
  const widths = Array.from({ length: columns }, (_, i) => ws.columns?.[i]?.width ?? null);
  return { columns, widths, rows, rowsCut: lastRow > shown, columnsCut: width > columns, lastRow };
}

/** 書き換えたセル 1 つだけを描き直した表（結合の広がりはそのまま。行を足したときは xlsxSheetView で作り直す） */
export function withXlsxCell(view: XlsxSheetView, ws: Worksheet, r: number, c: number): XlsxSheetView {
  const old = view.rows[r - 1]?.cells[c - 1];
  if (!old) return view;
  const rows = view.rows.map((row) => (row.number === r ? { ...row, cells: row.cells.map((cell, i) => (i === c - 1 ? cellView(ws.findCell(r, c), old.rowSpan, old.colSpan) : cell)) } : row));
  return { ...view, rows };
}

/** タブに出すシート（隠したシートは Excel と同じく出さない）。index は workbook.worksheets の中の位置 */
export function visibleXlsxSheets(workbook: Pick<Workbook, "worksheets">): { index: number; name: string }[] {
  return workbook.worksheets.flatMap((ws, index) => (ws.state === "hidden" || ws.state === "veryHidden" ? [] : [{ index, name: ws.name }]));
}

/**
 * 保存すると消える・崩れる部品（xlsx の zip の中の場所と、その呼び名）。exceljs は読めない部品を書き戻さないので、1 つでもあれば中で直させない
 * （壊さない側に倒す。図形・画像・メモも xl/drawings/ に入る）
 */
const LOSSY_PARTS: readonly { prefix: string; label: string }[] = [
  { prefix: "xl/charts/", label: "グラフ" },
  { prefix: "xl/chartsheets/", label: "グラフ" },
  { prefix: "xl/drawings/", label: "図形・画像・メモ" },
  { prefix: "xl/pivottables/", label: "ピボットテーブル" },
  { prefix: "xl/pivotcache/", label: "ピボットテーブル" },
  { prefix: "xl/vbaproject.bin", label: "マクロ" },
  { prefix: "xl/slicers/", label: "スライサー" },
  { prefix: "xl/slicercaches/", label: "スライサー" },
  { prefix: "xl/timelines/", label: "タイムライン" },
  { prefix: "xl/timelinecaches/", label: "タイムライン" },
  { prefix: "xl/externallinks/", label: "ほかのブックへのリンク" },
  { prefix: "xl/ctrlprops/", label: "フォームのコントロール" },
  { prefix: "xl/activex/", label: "ActiveX のコントロール" },
  { prefix: "xl/threadedcomments/", label: "コメント" },
  { prefix: "xl/querytables/", label: "クエリ" },
  { prefix: "xl/connections.xml", label: "データの接続" },
  { prefix: "xl/model/", label: "データモデル" },
  { prefix: "xl/richdata/", label: "セルの中の画像" },
];

/** zip の中の名前から、保存すると消える部品の呼び名（重ねずに並べる。なければ空） */
export function xlsxLossyParts(names: readonly string[]): string[] {
  const lower = names.map((n) => n.toLowerCase());
  return [...new Set(LOSSY_PARTS.filter((p) => lower.some((n) => n.startsWith(p.prefix))).map((p) => p.label))];
}

/** 図形の部品（xl/drawings/ の直下の .xml。メモの .vml と rels は除く） */
export const xlsxDrawingParts = (names: readonly string[]): string[] => names.filter((n) => /^xl\/drawings\/[^/]+\.xml$/i.test(n));

/**
 * 中身のない図形の部品。Excel 以外のアプリが作ったブックには、exceljs が読めない書き方の図形（名前空間の接頭辞なし）があり、読み込みごと失敗する。
 * 見るだけのブック（消える部品がある）は保存しないので、図形をこれに差し替えて読み直す（図形はもともと描かない）
 */
export const EMPTY_XLSX_DRAWING = '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>';

/** 中で直させないときの案内の文 */
export function xlsxLockedMessage(labels: readonly string[]): string {
  return `${labels.join("・")}が入っているので、ここでは直せません（保存すると消えるため）。直すときは既定のアプリ（Excel など）で開いてください。`;
}
