import assert from "node:assert/strict";
import { test } from "vitest";
import { ALWAYS_OPEN, foldRule, isFoldOpen } from "./foldRule";

test("いつも開く決まりは、覚えた値と絞り込みによらず開く", () => {
  for (const saved of [null, false, true]) for (const forceOpen of [false, true]) assert.equal(isFoldOpen(ALWAYS_OPEN, saved, forceOpen), true);
});

test("覚えた開閉は覚えた値を使い、覚えていなければ既定。絞り込みの間は覚えた値によらず開く", () => {
  const closedAtFirst = foldRule("children:1", false);
  assert.equal(isFoldOpen(closedAtFirst, null), false);
  assert.equal(isFoldOpen(closedAtFirst, true), true);
  assert.equal(isFoldOpen(foldRule("p1/g1", true), false), false);
  assert.equal(isFoldOpen(closedAtFirst, false, true), true);
});
