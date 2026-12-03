import assert from "node:assert/strict";
import { test } from "vitest";
import { xlsxCellStyle, xlsxColor } from "./xlsxStyleModel";

test("xlsxColor: ARGB（頭の透明さは捨てる）・RGB・テーマの色と明るさの調整。読めない色は null", () => {
  assert.equal(xlsxColor({ argb: "FFFF0000" }), "#FF0000");
  assert.equal(xlsxColor({ argb: "00ff0000" }), "#FF0000");
  assert.equal(xlsxColor({ argb: "4472c4" }), "#4472C4");
  assert.equal(xlsxColor({ theme: 4 }), "#4472C4");
  assert.equal(xlsxColor({ theme: 0, tint: -0.1499984740745262 }), "#D9D9D9");
  assert.equal(xlsxColor({ theme: 4, tint: 0.7999816888943144 }), "#DAE3F3");
  assert.equal(xlsxColor({ theme: 1, tint: 0.5 }), "#808080");
  assert.equal(xlsxColor({ theme: 99 }), null);
  assert.equal(xlsxColor({ argb: "red" }), null);
  assert.equal(xlsxColor(undefined), null);
});

test("xlsxCellStyle: 太字・斜体・打ち消し・寄せ。下線は出さない。何もなければ null、数は既定で右・真偽は真ん中", () => {
  assert.equal(xlsxCellStyle({}, "text"), null);
  assert.deepEqual(xlsxCellStyle({}, "number"), { textAlign: "right" });
  assert.deepEqual(xlsxCellStyle({}, "center"), { textAlign: "center" });
  assert.deepEqual(xlsxCellStyle({ font: { bold: true, italic: true, strike: true, underline: true } }, "text"), { fontWeight: "bold", fontStyle: "italic", textDecoration: "line-through" });
  assert.deepEqual(xlsxCellStyle({ alignment: { horizontal: "centerContinuous", vertical: "middle" } }, "number"), { textAlign: "center", verticalAlign: "middle" });
  assert.deepEqual(xlsxCellStyle({ alignment: { horizontal: "general" as never } }, "number"), { textAlign: "right" });
});

test("xlsxCellStyle: 塗りがあれば地の色と文字の色（指定がなければ黒）。塗りがなければ、黒・白・テーマの文字の色は画面の文字の色に任せる", () => {
  const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
  assert.deepEqual(xlsxCellStyle({ fill: solid("FFFFFF00") }, "text"), { backgroundColor: "#FFFF00", color: "#000000" });
  assert.deepEqual(xlsxCellStyle({ fill: solid("FFFFFF00"), font: { color: { argb: "FFFF0000" } } }, "text"), { backgroundColor: "#FFFF00", color: "#FF0000" });
  assert.deepEqual(xlsxCellStyle({ font: { color: { argb: "FFFF0000" } } }, "text"), { color: "#FF0000" });
  for (const color of [{ argb: "FF000000" }, { argb: "FFFFFFFF" }, { theme: 1 }, { theme: 0 }]) assert.equal(xlsxCellStyle({ font: { color } }, "text"), null);
  assert.equal(xlsxCellStyle({ fill: { type: "pattern", pattern: "none" } }, "text"), null);
  assert.deepEqual(xlsxCellStyle({ fill: { type: "pattern", pattern: "solid", fgColor: { theme: 4, tint: 0.7999816888943144 } as never } }, "text"), { backgroundColor: "#DAE3F3", color: "#000000" });
  assert.deepEqual(xlsxCellStyle({ fill: { type: "gradient", gradient: "angle", degree: 0, stops: [{ position: 0, color: { argb: "FF00FF00" } }] } }, "text"), { backgroundColor: "#00FF00", color: "#000000" });
});
