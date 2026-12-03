import assert from "node:assert/strict";
import { test } from "vitest";
import { TABLE_MAX_CELLS, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, tableCutNote, tableRowLimit } from "./tableLimits";

test("tableRowLimit: 列が少なければ行の上限、多ければセルの上限に収まる行の数（列が 0 でも 1 列として数える）", () => {
  assert.equal(tableRowLimit(1), TABLE_MAX_ROWS);
  assert.equal(tableRowLimit(0), TABLE_MAX_ROWS);
  assert.equal(tableRowLimit(TABLE_MAX_COLUMNS), Math.floor(TABLE_MAX_CELLS / TABLE_MAX_COLUMNS));
  assert.equal(tableRowLimit(30), Math.floor(TABLE_MAX_CELLS / 30));
});

test("tableCutNote: 切った行・列だけを並べ、続きの見方を添える", () => {
  assert.equal(tableCutNote(500, { rowsCut: true, columnsCut: false }, "続きは元の文字で。"), "表には最初の 500 行だけを出しています。続きは元の文字で。");
  assert.equal(tableCutNote(500, { rowsCut: false, columnsCut: true }, "続きは Excel で。"), `表には最初の ${TABLE_MAX_COLUMNS} 列だけを出しています。続きは Excel で。`);
  assert.equal(tableCutNote(500, { rowsCut: true, columnsCut: true }, ""), `表には最初の 500 行と最初の ${TABLE_MAX_COLUMNS} 列だけを出しています。`);
});
