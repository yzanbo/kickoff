import assert from "node:assert/strict";
import { test } from "vitest";
import { spliceText } from "./spliceText";

test("spliceText: 選んでいなければキャレットの位置に入れ、キャレットは入れた文の後ろ", () => {
  assert.deepEqual(spliceText("ab", { start: 1, end: 1 }, "XY"), { text: "aXYb", caret: 3 });
  assert.deepEqual(spliceText("", { start: 0, end: 0 }, "XY"), { text: "XY", caret: 2 });
  assert.deepEqual(spliceText("ab", { start: 2, end: 2 }, "XY"), { text: "abXY", caret: 4 });
});

test("spliceText: 選んだ範囲は置き換える（空の文なら消すだけで、キャレットは範囲の頭）", () => {
  assert.deepEqual(spliceText("abcd", { start: 1, end: 3 }, "X"), { text: "aXd", caret: 2 });
  assert.deepEqual(spliceText("abcd", { start: 1, end: 3 }, ""), { text: "ad", caret: 1 });
  assert.deepEqual(spliceText("/rev", { start: 0, end: 4 }, "/review "), { text: "/review ", caret: 8 });
});
