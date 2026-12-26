import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { progressCountsOf } from "./progressCounts";

/** 3 つの数を違う値にして、どれを読んだかを見る */
function count(state: TaskState, kind: "impl" | "fix" = "impl") {
  const read: string[] = [];
  const counts = progressCountsOf(state, {
    list: () => (read.push("list"), { total: 9, checked: 6, list: { kind, number: 1 } }),
    viewpoints: () => (read.push("viewpoints"), { total: 5, checked: 2 }),
    fixTargets: () => (read.push("fixTargets"), { fixTotal: 4, fixDone: 1 }),
  });
  return { counts, read };
}

test("progressCountsOf: 状態で決まる 1 つだけを読む", () => {
  assert.deepEqual(count("implementing"), { counts: { checked: 6, total: 9, list: { kind: "impl", number: 1 } }, read: ["list"] });
  assert.deepEqual(count("impl_reviewing"), { counts: { checked: 2, total: 5, list: null }, read: ["viewpoints"] });
  assert.deepEqual(count("spec_review_fixing"), { counts: { checked: 1, total: 4, list: null }, read: ["fixTargets"] });
  assert.deepEqual(count("design_writing"), { counts: null, read: [] });
});

test("progressCountsOf: 作業の種類と違うリストは数えず、まだ何もないときは null", () => {
  assert.equal(count("impl_review_fixing", "impl").counts, null);
  const none = { list: () => undefined, viewpoints: () => undefined, fixTargets: () => ({ fixTotal: 0, fixDone: 0 }) };
  assert.equal(progressCountsOf("implementing", none), null);
  assert.equal(progressCountsOf("spec_reviewing", none), null);
});
