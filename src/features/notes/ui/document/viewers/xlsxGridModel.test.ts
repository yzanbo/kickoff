import assert from "node:assert/strict";
import * as ExcelNs from "exceljs";
import { test } from "vitest";
import { xlsxMaster, xlsxMove } from "./xlsxGridModel";
import { xlsxSheetView } from "./xlsxSheetModel";

/** Node では exceljs（CommonJS）の中身が default に入る */
const { Workbook } = (ExcelNs as unknown as { default: typeof ExcelNs }).default;

/** 4 行 4 列で、B2:C3 を結合した表 */
function mergedView() {
  const ws = new Workbook().addWorksheet("表");
  ws.getCell("D4").value = 1;
  ws.mergeCells("B2:C3");
  return xlsxSheetView(ws);
}

test("xlsxMaster: 結合で隠れたセルは左上のセルに寄せ、表の外は表の中に寄せる", () => {
  const view = mergedView();
  assert.deepEqual(xlsxMaster(view, { r: 3, c: 3 }), { r: 2, c: 2 });
  assert.deepEqual(xlsxMaster(view, { r: 2, c: 3 }), { r: 2, c: 2 });
  assert.deepEqual(xlsxMaster(view, { r: 1, c: 3 }), { r: 1, c: 3 });
  assert.deepEqual(xlsxMaster(view, { r: 9, c: 0 }), { r: 4, c: 1 });
});

test("xlsxMove: 結合したセルからは広がりの外へ、結合の中へは左上のセルへ動く。端では動かない", () => {
  const view = mergedView();
  assert.deepEqual(xlsxMove(view, { r: 2, c: 2 }, 0, 1), { r: 2, c: 4 });
  assert.deepEqual(xlsxMove(view, { r: 2, c: 2 }, 1, 0), { r: 4, c: 2 });
  assert.deepEqual(xlsxMove(view, { r: 3, c: 4 }, 0, -1), { r: 2, c: 2 });
  assert.deepEqual(xlsxMove(view, { r: 1, c: 3 }, 1, 0), { r: 2, c: 2 });
  assert.deepEqual(xlsxMove(view, { r: 1, c: 1 }, -1, 0), { r: 1, c: 1 });
  assert.deepEqual(xlsxMove(view, { r: 4, c: 4 }, 0, 1), { r: 4, c: 4 });
});
