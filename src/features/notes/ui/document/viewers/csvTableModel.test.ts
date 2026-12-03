import assert from "node:assert/strict";
import { test } from "vitest";
import { csvDelimiterOf, csvTableOf } from "./csvTableModel";
import { TABLE_MAX_CELLS as CSV_TABLE_MAX_CELLS, TABLE_MAX_COLUMNS as CSV_TABLE_MAX_COLUMNS, TABLE_MAX_ROWS as CSV_TABLE_MAX_ROWS } from "./tableLimits";

const lines = (count: number, row: (i: number) => string) => Array.from({ length: count }, (_, i) => row(i)).join("\n");

test("csvDelimiterOf: .tsv はタブ、.csv はカンマ（大文字・小文字は問わない）", () => {
  assert.equal(csvDelimiterOf("データ/a.csv"), ",");
  assert.equal(csvDelimiterOf("b.TSV"), "\t");
});

test("csvTableOf: 1 行目を見出しに、どの行も同じ列の数にそろえる（囲みの中の区切り・改行はセルの中）", () => {
  assert.deepEqual(csvTableOf('名前,メモ\n山田,"1 行目\n2 行目"\n佐藤\n田中,a,"b,c"\n', ","), {
    header: ["名前", "メモ", ""],
    rows: [
      ["山田", "1 行目\n2 行目", ""],
      ["佐藤", "", ""],
      ["田中", "a", "b,c"],
    ],
    rowsCut: false,
    columnsCut: false,
  });
  assert.deepEqual(csvTableOf("a\tb,c\n1\t2", "\t").header, ["a", "b,c"]);
  assert.deepEqual(csvTableOf("", ","), { header: null, rows: [], rowsCut: false, columnsCut: false });
  assert.deepEqual(csvTableOf("見出しだけ\n", ","), { header: ["見出しだけ"], rows: [], rowsCut: false, columnsCut: false });
});

test("csvTableOf: 行は上限まで（ちょうど上限なら切らない）", () => {
  const exact = csvTableOf(`h\n${lines(CSV_TABLE_MAX_ROWS, String)}\n`, ",");
  assert.equal(exact.rows.length, CSV_TABLE_MAX_ROWS);
  assert.equal(exact.rowsCut, false);
  const over = csvTableOf(`h\n${lines(CSV_TABLE_MAX_ROWS + 5, String)}`, ",");
  assert.equal(over.rows.length, CSV_TABLE_MAX_ROWS);
  assert.deepEqual(over.rows.at(-1), [String(CSV_TABLE_MAX_ROWS - 1)]);
  assert.equal(over.rowsCut, true);
});

test("csvTableOf: 列の多い表はセルの上限に収まるまで行を減らし、列も上限で切る", () => {
  const wide = (columns: number) => Array.from({ length: columns }, (_, i) => `c${i}`).join(",");
  const many = csvTableOf(`${wide(100)}\n${lines(1_000, () => wide(100))}`, ",");
  assert.equal(many.rows.length, CSV_TABLE_MAX_CELLS / 100);
  assert.equal(many.rowsCut, true);
  assert.equal(many.columnsCut, false);
  const tooWide = csvTableOf(`${wide(CSV_TABLE_MAX_COLUMNS + 50)}\n1,2`, ",");
  assert.equal(tooWide.header?.length, CSV_TABLE_MAX_COLUMNS);
  assert.equal(tooWide.header?.at(-1), `c${CSV_TABLE_MAX_COLUMNS - 1}`);
  assert.equal(tooWide.rows[0]?.length, CSV_TABLE_MAX_COLUMNS);
  assert.equal(tooWide.columnsCut, true);
  assert.equal(tooWide.rowsCut, false);
});
