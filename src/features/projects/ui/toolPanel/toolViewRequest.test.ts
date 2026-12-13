import assert from "node:assert/strict";
import { test } from "vitest";
import { commitRequest, requestWorktree, trashItemRequest } from "./toolViewRequest";

test("commitRequest: 「履歴」でコミットを選ぶ頼み（本体なら作業場所を省き、ワークツリーならその作業場所で開く）", () => {
  assert.deepEqual(commitRequest("abc123", null, null), { kind: "commit", commit: { hash: "abc123", path: null } });
  const inWorktree = commitRequest("abc123", "src/a.ts", "/wt");
  assert.deepEqual(inWorktree, { kind: "commit", commit: { hash: "abc123", path: "src/a.ts", worktree: "/wt" } });
  assert.equal(requestWorktree(inWorktree), "/wt");
});

test("trashItemRequest: 「ゴミ箱」でその行を光らせる頼み（作業場所を持たない）", () => {
  const request = trashItemRequest("20261213-ab:cd");
  assert.deepEqual(request, { kind: "trashItem", id: "20261213-ab:cd" });
  assert.equal(requestWorktree(request), undefined);
});
