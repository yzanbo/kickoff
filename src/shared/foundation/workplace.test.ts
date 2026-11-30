import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktree } from "./testing/data";
import { isUsableWorktree, workplaceText } from "./workplace";

test("workplaceText: 本体とワークツリー", () => {
  assert.equal(workplaceText(null, "main"), "本体 | main");
  assert.equal(workplaceText(null, null), "本体");
  assert.equal(workplaceText("/r/app-worktrees/feat-x", "feat-x"), "WT | feat-x");
  assert.equal(workplaceText("/r/app-worktrees/detached", null), "WT | detached");
});

test("isUsableWorktree: フォルダが消えた・プロジェクトのフォルダがないワークツリーは使えない", () => {
  assert.equal(isUsableWorktree(makeWorktree("/wt/a")), true);
  assert.equal(isUsableWorktree(makeWorktree("/wt/gone", { prunable: true })), false);
  assert.equal(isUsableWorktree(makeWorktree("/wt/b/app", { root: "/wt/b", folder_missing: true })), false);
});
