import assert from "node:assert/strict";
import { test } from "vitest";
import { bubbleEditKey, isBubbleEditFrom, isBubbleEditOf } from "./bubbleEditKeys";

test("isBubbleEditFrom: そのチャットの、巻き戻した発言とそれより後ろの発言の書きかけだけ", () => {
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 10), 1, 10), true);
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 12), 1, 10), true);
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 9), 1, 10), false);
  assert.equal(isBubbleEditFrom(bubbleEditKey(11, 12), 1, 10), false);
  assert.equal(isBubbleEditFrom("1:x", 1, 0), false);
});

test("isBubbleEditOf: そのチャットの書きかけだけ（番号の頭が同じ別のチャットは含めない）", () => {
  assert.equal(isBubbleEditOf(bubbleEditKey(1, 10), 1), true);
  assert.equal(isBubbleEditOf(bubbleEditKey(11, 10), 1), false);
});
