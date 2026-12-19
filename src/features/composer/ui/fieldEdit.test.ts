import assert from "node:assert/strict";
import { test } from "vitest";
import { caretAfterReplace } from "./fieldEdit";

test("caretAfterReplace: 範囲の前はそのまま・後ろは伸び縮みした分ずらす・中は入れた文の後ろ", () => {
  const range = { start: 4, end: 10 };
  assert.equal(caretAfterReplace(2, range, 3), 2);
  assert.equal(caretAfterReplace(4, range, 3), 4);
  assert.equal(caretAfterReplace(10, range, 3), 7);
  assert.equal(caretAfterReplace(15, range, 3), 12);
  assert.equal(caretAfterReplace(15, range, 9), 18);
  assert.equal(caretAfterReplace(6, range, 3), 7);
});
