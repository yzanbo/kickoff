import assert from "node:assert/strict";
import { test } from "vitest";
import { slowdownOf, timeLimitMs } from "./timeLimit";

test("slowdownOf: 中央値を混んでいないときの時間で割り、速いときも 1 より小さくしない", () => {
  assert.equal(slowdownOf([18, 9, 27], 9), 2);
  assert.equal(slowdownOf([4, 5, 6], 9), 1);
  // 1 回だけ遅れても中央値は動かない
  assert.equal(slowdownOf([9, 100, 9], 9), 1);
});

test("timeLimitMs: 上限は混んでいないときの値より小さくならない", () => {
  assert.ok(timeLimitMs(300) >= 300);
});
