import assert from "node:assert/strict";
import { test } from "vitest";
import { STATE_STRENGTH } from "./state";
import { inStateOrder, STATE_ORDER } from "./stateOrder";

test("STATE_ORDER: 下書き → 作業中 → 回答待ち → 未読 → 既読 → 失敗。エージェントの状態はどれも入っている", () => {
  assert.deepEqual([...STATE_ORDER], ["draft", "running", "needs_input", "unread", "read", "failed"]);
  for (const state of STATE_STRENGTH) assert.ok((STATE_ORDER as readonly string[]).includes(state), state);
});

test("inStateOrder: 渡した順によらず全体の順にそろえ、渡さなかった状態は飛ばす", () => {
  assert.deepEqual(inStateOrder(["failed", "unread", "needs_input"]), ["needs_input", "unread", "failed"]);
  assert.deepEqual(inStateOrder(["unread", "draft"]), ["draft", "unread"]);
  assert.deepEqual(inStateOrder([]), []);
});
