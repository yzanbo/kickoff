import assert from "node:assert/strict";
import { test } from "vitest";
import { afterRowRename } from "./rowRename";

test("afterRowRename: 済んだら書いている行を閉じ、同じ名前で断られたら、書いた名前で欄を作り直す", () => {
  const now = { path: "a/会議.md", round: 0 };
  assert.equal(afterRowRename(now, "a/会議.md", "done", "打ち合わせ"), null);
  assert.deepEqual(afterRowRename(now, "a/会議.md", "taken", "打ち合わせ"), { path: "a/会議.md", initial: "打ち合わせ", round: 1 });
});

test("afterRowRename: 待つ間に書き始めたほかの行は、先の変更が済んでも断られても閉じない", () => {
  const other = { path: "調べもの.md", round: 0 };
  assert.equal(afterRowRename(other, "会議.md", "done", "打ち合わせ"), other);
  assert.equal(afterRowRename(other, "会議.md", "taken", "打ち合わせ"), other);
  assert.equal(afterRowRename(null, "会議.md", "taken", "打ち合わせ"), null);
});

test("afterRowRename: 作り直しても、行に添えたほかの項目は残す", () => {
  const now = { path: "案.md", round: 1, created: true };
  assert.deepEqual(afterRowRename(now, "案.md", "taken", "別の案"), { path: "案.md", initial: "別の案", round: 2, created: true });
});
