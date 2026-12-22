import assert from "node:assert/strict";
import { test } from "vitest";
import { hasWorktreeKeys, isGoneWorktreeKey } from "./worktreeKeys";

test("isGoneWorktreeKey: そのプロジェクトの、一覧にないワークツリーの書きかけだけ（本体・ほかのプロジェクトは残す）", () => {
  const keys = ["1:", "1:/wt/a", "1:/wt/gone", "12:/wt/x", "2:/wt/gone"];
  assert.deepEqual(keys.filter((key) => isGoneWorktreeKey(key, 1, new Set(["/repo", "/wt/a"]))), ["1:/wt/gone"]);
  assert.deepEqual(keys.filter((key) => isGoneWorktreeKey(key, 3, new Set())), []);
});

test("isGoneWorktreeKey: 後ろにファイルのパスが付いたキーも、ワークツリーで見る（本体のファイル・名前の頭が同じワークツリーを取り違えない）", () => {
  const keys = ["1::src/a.ts", "1:/wt/a:src/a.ts", "1:/wt/ab:src/a.ts"];
  assert.deepEqual(keys.filter((key) => isGoneWorktreeKey(key, 1, new Set(["/repo", "/wt/a"]))), ["1:/wt/ab:src/a.ts"]);
  assert.equal(hasWorktreeKeys(["1::src/a.ts"], 1), false);
});

test("hasWorktreeKeys: ワークツリーの書きかけがあるときだけ一覧を聞きに行く", () => {
  assert.equal(hasWorktreeKeys(["1:"], 1), false);
  assert.equal(hasWorktreeKeys(["1:", "12:/wt"], 1), false);
  assert.equal(hasWorktreeKeys(["1:/wt"], 1), true);
});
