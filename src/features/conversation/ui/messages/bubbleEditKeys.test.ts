import assert from "node:assert/strict";
import { test } from "vitest";
import { bubbleEditKey, isBubbleEditFrom } from "./bubbleEditKeys";

test("isBubbleEditFrom: そのチャットの、巻き戻した発言とそれより後ろの発言の書きかけだけ", () => {
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 10), 1, 10), true);
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 12), 1, 10), true);
  assert.equal(isBubbleEditFrom(bubbleEditKey(1, 9), 1, 10), false);
  assert.equal(isBubbleEditFrom(bubbleEditKey(11, 12), 1, 10), false);
  assert.equal(isBubbleEditFrom("1:x", 1, 0), false);
});
