import assert from "node:assert/strict";
import * as ExcelNs from "exceljs";
import { test } from "vitest";
import { visibleXlsxSheets, withXlsxCell, xlsxDrawingParts, xlsxLockedMessage, xlsxLossyParts, xlsxSheetView } from "./xlsxSheetModel";
import { TABLE_MAX_CELLS, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS } from "./tableLimits";

/** Node では exceljs（CommonJS）の中身が default に入る */
const { Workbook } = (ExcelNs as unknown as { default: typeof ExcelNs }).default;

test("xlsxSheetView: 行と列・文字・式の答え・見た目・列の幅。結合は左上のセルが広がり、隠れたセルは null", () => {
  const ws = new Workbook().addWorksheet("売上");
  ws.addRow(["月", "数", "メモ"]);
  ws.addRow(["1月", 10, "a"]);
  ws.getCell("B3").value = { formula: "B2*2", result: 20 };
  ws.mergeCells("A4:B5");
  ws.getCell("A4").value = "結合";
  ws.getCell("A1").font = { bold: true };
  ws.getColumn(3).width = 30;
  const view = xlsxSheetView(ws);
  assert.equal(view.columns, 3);
  assert.equal(view.lastRow, 5);
  assert.deepEqual(view.widths, [null, null, 30]);
  assert.deepEqual(view.rows.map((r) => r.number), [1, 2, 3, 4, 5]);
  assert.deepEqual(view.rows[0].cells.map((c) => c?.text), ["月", "数", "メモ"]);
  assert.deepEqual(view.rows[0].cells[0]?.style, { fontWeight: "bold" });
  assert.equal(view.rows[1].cells[1]?.kind, "number");
  assert.deepEqual([view.rows[2].cells[1]?.text, view.rows[2].cells[1]?.formula, view.rows[2].cells[1]?.editable], ["20", "=B2*2", false]);
  assert.deepEqual([view.rows[3].cells[0]?.text, view.rows[3].cells[0]?.rowSpan, view.rows[3].cells[0]?.colSpan], ["結合", 2, 2]);
  assert.deepEqual(view.rows[3].cells.map((c) => c === null), [false, true, false]);
  assert.deepEqual(view.rows[4].cells.map((c) => c === null), [true, true, false]);
  assert.deepEqual([view.rowsCut, view.columnsCut], [false, false]);
});

test("xlsxSheetView: 読むだけでセル・行を足さない。空のシートも 1 つのセルを出す", () => {
  const ws = new Workbook().addWorksheet("空");
  const empty = xlsxSheetView(ws);
  assert.deepEqual([empty.columns, empty.rows.length, empty.rows[0].cells.length, empty.lastRow], [1, 1, 1, 0]);
  assert.equal(ws.rowCount, 0);
  ws.getCell("C3").value = 1;
  xlsxSheetView(ws);
  assert.equal(ws.findCell(1, 1), undefined);
  assert.equal(ws.findRow(2), undefined);
});

test("xlsxSheetView: 上限（行 2,000・列 200・セル 40,000）を超えた分は出さず、切った印を付ける", () => {
  const tall = new Workbook().addWorksheet("縦");
  for (let r = 1; r <= TABLE_MAX_ROWS + 3; r++) tall.getCell(r, 1).value = r;
  const t = xlsxSheetView(tall);
  assert.deepEqual([t.rows.length, t.rowsCut, t.lastRow], [TABLE_MAX_ROWS, true, TABLE_MAX_ROWS + 3]);
  const wide = new Workbook().addWorksheet("横");
  wide.getCell(1, TABLE_MAX_COLUMNS + 5).value = "端";
  for (let r = 1; r <= 300; r++) wide.getCell(r, 1).value = r;
  const w = xlsxSheetView(wide);
  assert.deepEqual([w.columns, w.columnsCut, w.rows.length, w.rowsCut], [TABLE_MAX_COLUMNS, true, TABLE_MAX_CELLS / TABLE_MAX_COLUMNS, true]);
});

test("withXlsxCell: 書き換えたセルだけを描き直し、ほかの行は同じものを使う", () => {
  const ws = new Workbook().addWorksheet("表");
  ws.addRow(["a", "b"]);
  ws.addRow(["c", "d"]);
  const view = xlsxSheetView(ws);
  ws.getCell("B2").value = 5;
  const next = withXlsxCell(view, ws, 2, 2);
  assert.equal(next.rows[1].cells[1]?.text, "5");
  assert.equal(next.rows[0], view.rows[0]);
  assert.equal(view.rows[1].cells[1]?.text, "d");
  assert.equal(withXlsxCell(view, ws, 9, 9), view);
});

test("visibleXlsxSheets: 隠したシートはタブに出さない（位置はブックの中の位置）", () => {
  const book = new Workbook();
  book.addWorksheet("一");
  book.addWorksheet("隠し", { state: "hidden" });
  book.addWorksheet("三");
  assert.deepEqual(visibleXlsxSheets(book), [
    { index: 0, name: "一" },
    { index: 2, name: "三" },
  ]);
});

test("xlsxLossyParts・xlsxLockedMessage: 保存すると消える部品（グラフ・図形・ピボット・マクロなど）を zip の中の名前で見分ける", () => {
  const plain = ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml", "xl/theme/theme1.xml", "xl/sharedStrings.xml"];
  assert.deepEqual(xlsxLossyParts(plain), []);
  assert.deepEqual(xlsxLossyParts([...plain, "xl/charts/chart1.xml", "xl/drawings/drawing1.xml", "xl/drawings/_rels/drawing1.xml.rels"]), ["グラフ", "図形・画像・メモ"]);
  assert.deepEqual(xlsxLossyParts(["xl/pivotTables/pivotTable1.xml", "xl/pivotCache/pivotCacheDefinition1.xml", "xl/vbaProject.bin"]), ["ピボットテーブル", "マクロ"]);
  for (const name of ["xl/chartsheets/sheet1.xml", "xl/slicers/slicer1.xml", "xl/slicerCaches/a.xml", "xl/timelines/t.xml", "xl/externalLinks/externalLink1.xml", "xl/ctrlProps/ctrlProp1.xml", "xl/activeX/activeX1.xml", "xl/threadedComments/c.xml", "xl/queryTables/q.xml", "xl/connections.xml", "xl/model/item.data", "xl/richData/rdrichvalue.xml"]) {
    assert.equal(xlsxLossyParts([...plain, name]).length, 1, name);
  }
  assert.equal(xlsxLockedMessage(["グラフ", "マクロ"]), "グラフ・マクロが入っているので、ここでは直せません（保存すると消えるため）。直すときは既定のアプリ（Excel など）で開いてください。");
});

test("xlsxDrawingParts: 差し替える図形の部品は xl/drawings/ の直下の .xml だけ（メモの .vml・rels・グラフは含めない）", () => {
  const names = ["xl/drawings/", "xl/drawings/drawing1.xml", "xl/drawings/Drawing2.XML", "xl/drawings/_rels/drawing1.xml.rels", "xl/drawings/vmlDrawing1.vml", "xl/charts/chart1.xml", "xl/worksheets/sheet1.xml"];
  assert.deepEqual(xlsxDrawingParts(names), ["xl/drawings/drawing1.xml", "xl/drawings/Drawing2.XML"]);
});
