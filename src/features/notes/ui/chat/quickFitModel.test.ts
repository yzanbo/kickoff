import assert from "node:assert/strict";
import { test } from "vitest";
import { isQuickCramped } from "./quickFitModel";

test("本文が十分残る高さなら、入力欄を畳まない", () => {
  assert.equal(isQuickCramped({ body: 520, slot: 174, quick: 174 }), false);
  assert.equal(isQuickCramped({ body: 160, slot: 174, quick: 174 }), false);
});

test("本文が足りなければ畳み、畳んだあとの高さで測っても答えが変わらない", () => {
  assert.equal(isQuickCramped({ body: 134, slot: 174, quick: 174 }), true);
  assert.equal(isQuickCramped({ body: 308, slot: 0, quick: 174 }), true);
});

test("本文が 0 になって入力欄がはみ出していても、畳んだあとも、足りないとみなす", () => {
  assert.equal(isQuickCramped({ body: 0, slot: 174, quick: 174 }), true);
  assert.equal(isQuickCramped({ body: 116, slot: 0, quick: 174 }), true);
});

test("欄が高くなれば、畳んでいる状態から戻す", () => {
  assert.equal(isQuickCramped({ body: 334, slot: 0, quick: 174 }), false);
});
