import assert from "node:assert/strict";
import { test } from "vitest";
import { stepTabKey } from "./neighborTab";

test("stepTabKey: 見た目の並びで隣へ。端では反対の端へ回る", () => {
  const order = ["a", "b", "c"];
  assert.equal(stepTabKey(order, "a", 1), "b");
  assert.equal(stepTabKey(order, "c", 1), "a");
  assert.equal(stepTabKey(order, "b", -1), "a");
  assert.equal(stepTabKey(order, "a", -1), "c");
});

test("stepTabKey: タブが 1 つ・ないときは動かない。表示中のタブが並びになければ端から", () => {
  assert.equal(stepTabKey(["a"], "a", 1), null);
  assert.equal(stepTabKey([], null, 1), null);
  assert.equal(stepTabKey(["a", "b"], null, 1), "a");
  assert.equal(stepTabKey(["a", "b"], "zzz", -1), "b");
  assert.equal(stepTabKey(["a"], null, -1), "a");
});
