import assert from "node:assert/strict";
import { test } from "vitest";
import { changeRequest, commitRequest, fileRequest, trashItemRequest } from "./toolViewRequest";

test("fileRequest: 「ファイル」でファイルを開く頼み（行がなければ省き、作業場所は一番上の worktree。本体なら省く）", () => {
  assert.deepEqual(fileRequest("src/a.ts", null), { kind: "file", path: "src/a.ts" });
  assert.deepEqual(fileRequest("src/a.ts", "/wt", 12), { kind: "file", path: "src/a.ts", line: 12, worktree: "/wt" });
});

test("commitRequest: 「履歴」でコミットを選ぶ頼み（本体なら作業場所を省き、ワークツリーならその作業場所で開く）", () => {
  assert.deepEqual(commitRequest("abc123", null, null), { kind: "commit", hash: "abc123", path: null });
  assert.deepEqual(commitRequest("abc123", "src/a.ts", "/wt"), { kind: "commit", hash: "abc123", path: "src/a.ts", worktree: "/wt" });
});

test("changeRequest: 「変更」でファイルを選ぶ頼み（本体なら作業場所を省き、ワークツリーならその作業場所で開く）", () => {
  assert.deepEqual(changeRequest("src/a.ts", null), { kind: "change", path: "src/a.ts" });
  assert.deepEqual(changeRequest("src/a.ts", "/wt"), { kind: "change", path: "src/a.ts", worktree: "/wt" });
});

test("trashItemRequest: 「ゴミ箱」でその行を光らせる頼み（作業場所を持たない）", () => {
  assert.deepEqual(trashItemRequest("20261213-ab:cd"), { kind: "trashItem", id: "20261213-ab:cd" });
});
