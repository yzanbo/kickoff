import assert from "node:assert/strict";
import { test } from "vitest";
import { queueHoldView } from "./queueHold";

const hold = { item_id: "q1", kind: "task_review", reason: "実装した作業場所と異なります" };

test("queueHoldView: 保留があれば止めている間も知らせに出し、見出しの理由は止めていないときだけ。保留がなければどちらも出さない", () => {
  assert.deepEqual(queueHoldView({ hold }, false), { notice: hold, headReason: "実装した作業場所と異なります" });
  assert.deepEqual(queueHoldView({ hold }, true), { notice: hold, headReason: null });
  assert.deepEqual(queueHoldView({ hold: null }, false), { notice: null, headReason: null });
  assert.deepEqual(queueHoldView({ hold: null }, true), { notice: null, headReason: null });
});
