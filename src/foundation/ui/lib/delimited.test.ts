import assert from "node:assert/strict";
import { test } from "vitest";
import { parseDelimited } from "./delimited";

test("parseDelimited: 囲み・\"\"・囲みの中の区切りと改行・CRLF・BOM・終わりの改行", () => {
  assert.deepEqual(parseDelimited('﻿id,name\r\n1,"O""Neil, Jr."\r\n2,"a\r\nb"\n', ","), {
    rows: [
      ["id", "name"],
      ["1", 'O"Neil, Jr.'],
      ["2", "a\r\nb"],
    ],
    more: false,
  });
  assert.deepEqual(parseDelimited("a\t\tc\n\nx", "\t").rows, [["a", "", "c"], [""], ["x"]]);
  // CR だけの改行も行の終わり
  assert.deepEqual(parseDelimited("a,b\rc,d", ",").rows, [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseDelimited("", ","), { rows: [], more: false });
});

test("parseDelimited: 崩れた囲みは止めずにセルの文字にし、囲んだ空のセルだけの最後の行も 1 行に数える", () => {
  // 囲んでいないセルの途中の " と、閉じたあとの文字
  assert.deepEqual(parseDelimited('a"b,"c"d,e', ",").rows, [['a"b', "cd", "e"]]);
  // 閉じていない囲みは終わりまで 1 つのセル
  assert.deepEqual(parseDelimited('x,"y\nz', ",").rows, [["x", "y\nz"]]);
  assert.deepEqual(parseDelimited('a\n""', ",").rows, [["a"], [""]]);
  // TSV の区切りはタブだけ（カンマはセルの文字）
  assert.deepEqual(parseDelimited("a,b\tc", "\t").rows, [["a,b", "c"]]);
});

test("parseDelimited: maxRows の行で止め、続きがあれば more（終わりの改行だけなら続きはない）", () => {
  assert.deepEqual(parseDelimited("1\n2\n3\n", ",", 2), { rows: [["1"], ["2"]], more: true });
  assert.deepEqual(parseDelimited("1\n2\n", ",", 2), { rows: [["1"], ["2"]], more: false });
  assert.deepEqual(parseDelimited("1\n2", ",", 2), { rows: [["1"], ["2"]], more: false });
  // 囲みの中の改行は行の終わりに数えない
  assert.deepEqual(parseDelimited('"a\nb"\nc', ",", 1), { rows: [["a\nb"]], more: true });
});
