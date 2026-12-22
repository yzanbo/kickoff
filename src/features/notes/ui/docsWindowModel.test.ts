import assert from "node:assert/strict";
import { test } from "vitest";
import { docsWindowTitle, emptiedOut } from "./docsWindowModel";

test("タブがあった欄が空になったときだけ閉じる（タブが届く前は閉じない）", () => {
  assert.equal(emptiedOut(0, 0), false);
  assert.equal(emptiedOut(0, 1), false);
  assert.equal(emptiedOut(2, 1), false);
  assert.equal(emptiedOut(1, 0), true);
});

test("ウィンドウの名前はプロジェクトの名前を添える（分からなければ「資料」）", () => {
  assert.equal(docsWindowTitle("kickoff"), "資料 — kickoff");
  assert.equal(docsWindowTitle(undefined), "資料");
  assert.equal(docsWindowTitle(""), "資料");
});
