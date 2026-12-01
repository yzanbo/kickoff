import assert from "node:assert/strict";
import { test } from "vitest";
import { summaryState } from "./chatState";

test("summaryState: 回答待ち > 作業中 > 失敗 > 未読 > 既読 の順で強いものを 1 つ出す（空なら既読）", () => {
  assert.deepEqual(summaryState([]), { state: "read", unread: false });
  assert.deepEqual(summaryState(["read", "read"]), { state: "read", unread: false });
  assert.deepEqual(summaryState(["read", "unread"]), { state: "unread", unread: false });
  assert.deepEqual(summaryState(["unread", "failed"]), { state: "failed", unread: false });
  assert.deepEqual(summaryState(["failed", "running"]), { state: "running", unread: false });
  assert.deepEqual(summaryState(["running", "needs_input", "unread"]), { state: "needs_input", unread: false });
});

test("summaryState: 作業中で、ほかに未読があれば、リングに緑の点を重ねる（unread）", () => {
  assert.deepEqual(summaryState(["running", "unread", "read"]), { state: "running", unread: true });
  assert.deepEqual(summaryState(["running", "read"]), { state: "running", unread: false });
});
