import assert from "node:assert/strict";
import { test } from "vitest";
import { hasWorktreeKeys, isStaleCommitKey } from "./commitDraftKeys";

test("isStaleCommitKey: そのプロジェクトの、一覧にないワークツリーの書きかけだけ（本体・ほかのプロジェクトは残す）", () => {
  const keys = ["1:", "1:/wt/a", "1:/wt/gone", "12:/wt/x", "2:/wt/gone"];
  assert.deepEqual(keys.filter((key) => isStaleCommitKey(key, 1, new Set(["/repo", "/wt/a"]))), ["1:/wt/gone"]);
  assert.deepEqual(keys.filter((key) => isStaleCommitKey(key, 3, new Set())), []);
});

test("hasWorktreeKeys: ワークツリーの書きかけがあるときだけ一覧を聞きに行く", () => {
  assert.equal(hasWorktreeKeys(["1:"], 1), false);
  assert.equal(hasWorktreeKeys(["1:", "12:/wt"], 1), false);
  assert.equal(hasWorktreeKeys(["1:/wt"], 1), true);
});
