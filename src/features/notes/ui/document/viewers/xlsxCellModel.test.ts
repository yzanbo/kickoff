import assert from "node:assert/strict";
import * as ExcelNs from "exceljs";
import { test } from "vitest";
import { applyXlsxInput, columnName, isEditableXlsxCell, xlsxCellText, xlsxEditText, xlsxInputValue } from "./xlsxCellModel";

/** Node では exceljs（CommonJS）の中身が default に入る */
const { Workbook } = (ExcelNs as unknown as { default: typeof ExcelNs }).default;
const sheet = () => new Workbook().addWorksheet("表");

test("xlsxCellText: 数・日付は表示形式で、文字・真偽・エラー・リッチテキスト・リンクは文字に。式は最後に計算した答え（なければ式）", () => {
  const ws = sheet();
  const at = (address: string, value: unknown, numFmt?: string) => {
    const cell = ws.getCell(address);
    cell.value = value as never;
    if (numFmt) cell.numFmt = numFmt;
    return xlsxCellText(cell);
  };
  assert.deepEqual(at("A1", 1234.5, "#,##0.00"), { text: "1,234.50", kind: "number", formula: null, uncalculated: false });
  assert.deepEqual(at("A2", new Date(Date.UTC(2026, 11, 3)), "yyyy/mm/dd"), { text: "2026/12/03", kind: "number", formula: null, uncalculated: false });
  assert.equal(at("A3", "月").text, "月");
  assert.deepEqual(at("A4", true), { text: "TRUE", kind: "center", formula: null, uncalculated: false });
  assert.deepEqual(at("A5", { error: "#N/A" }), { text: "#N/A", kind: "center", formula: null, uncalculated: false });
  assert.equal(at("A6", { richText: [{ text: "太", font: { bold: true } }, { text: "字" }] }).text, "太字");
  assert.equal(at("A7", { text: "リンク", hyperlink: "https://example.com" }).text, "リンク");
  assert.equal(at("A8", null).text, "");
  assert.deepEqual(at("A9", { formula: "SUM(A1:A1)", result: 1234.5 }, "0"), { text: "1235", kind: "number", formula: "=SUM(A1:A1)", uncalculated: false });
  assert.deepEqual(at("A10", { formula: "SUM(B2:B4)" }), { text: "=SUM(B2:B4)", kind: "text", formula: "=SUM(B2:B4)", uncalculated: true });
});

test("xlsxEditText・isEditableXlsxCell: 数は表示形式なしの元の数、日付は表示の形。式のセルは書き換えない", () => {
  const ws = sheet();
  ws.getCell("A1").value = 0.125;
  ws.getCell("A1").numFmt = "0.0%";
  ws.getCell("A2").value = new Date(Date.UTC(2026, 11, 3));
  ws.getCell("A2").numFmt = "yyyy/mm/dd";
  ws.getCell("A3").value = { formula: "A1*2", result: 0.25 };
  assert.equal(xlsxEditText(ws.getCell("A1")), "0.125");
  assert.equal(xlsxEditText(ws.getCell("A2")), "2026/12/03");
  assert.equal(xlsxEditText(ws.getCell("B9")), "");
  assert.equal(isEditableXlsxCell(ws.getCell("A1")), true);
  assert.equal(isEditableXlsxCell(ws.getCell("A3")), false);
});

test("xlsxInputValue: 空は消す・数として読めれば数（全角・桁区切りも）・ほかは文字のまま。表示形式が文字（@）ならいつも文字", () => {
  assert.equal(xlsxInputValue(""), null);
  assert.equal(xlsxInputValue("42"), 42);
  assert.equal(xlsxInputValue(" -3.5 "), -3.5);
  assert.equal(xlsxInputValue("1e3"), 1000);
  assert.equal(xlsxInputValue("１２３"), 123);
  assert.equal(xlsxInputValue("1,234.5"), 1234.5);
  assert.equal(xlsxInputValue("1,23"), "1,23");
  assert.equal(xlsxInputValue("2026/12/03"), "2026/12/03");
  assert.equal(xlsxInputValue("TRUE"), "TRUE");
  assert.equal(xlsxInputValue("10%"), "10%");
  assert.equal(xlsxInputValue("007", "@"), "007");
  assert.equal(xlsxInputValue(" "), " ");
});

test("applyXlsxInput: 書式を残して値を替える。変わっていなければ何もしない。リンクは残して文字だけ替える。式は替えない", () => {
  const ws = sheet();
  const cell = ws.getCell("A1");
  cell.value = 10;
  cell.font = { bold: true };
  cell.numFmt = "#,##0";
  assert.equal(applyXlsxInput(cell, "10"), false);
  assert.equal(applyXlsxInput(cell, "2,000"), true);
  assert.equal(cell.value, 2000);
  assert.deepEqual(cell.font, { bold: true });
  assert.equal(cell.numFmt, "#,##0");
  assert.equal(applyXlsxInput(cell, "メモ"), true);
  assert.equal(cell.value, "メモ");
  assert.equal(applyXlsxInput(cell, ""), true);
  assert.equal(cell.value, null);
  const link = ws.getCell("A2");
  link.value = { text: "旧", hyperlink: "https://example.com" };
  assert.equal(applyXlsxInput(link, "新"), true);
  assert.deepEqual(link.value, { text: "新", hyperlink: "https://example.com" });
  const formula = ws.getCell("A3");
  formula.value = { formula: "A1", result: 1 };
  assert.equal(applyXlsxInput(formula, "5"), false);
  assert.deepEqual(formula.value, { formula: "A1", result: 1 });
});

test("columnName: 列の番号を A, B, …, Z, AA の名前に", () => {
  assert.deepEqual([1, 2, 26, 27, 52, 53, 702, 703, 16_384].map(columnName), ["A", "B", "Z", "AA", "AZ", "BA", "ZZ", "AAA", "XFD"]);
});
