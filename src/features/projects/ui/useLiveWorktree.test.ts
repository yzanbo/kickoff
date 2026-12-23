import assert from "node:assert/strict";
import { test } from "vitest";
import { shownWorktreeOf } from "./useLiveWorktree";

const at = { projectId: 1, worktree: "/wt" };

test("一覧にある作業場所はそのまま、本当にないと分かったら本体", () => {
  assert.equal(shownWorktreeOf(at, { missing: false, gone: false, shown: null }), "/wt");
  assert.equal(shownWorktreeOf(at, { missing: true, gone: true, shown: at }), null);
});

test("確かめている間: 初めてなら描かず、見せていたものがあればそのまま見せる。ほかのプロジェクトで見せていたものは使わない", () => {
  const checking = { missing: true, gone: false };
  assert.equal(shownWorktreeOf(at, { ...checking, shown: null }), undefined);
  assert.equal(shownWorktreeOf(at, { ...checking, shown: at }), "/wt");
  assert.equal(shownWorktreeOf(at, { ...checking, shown: { projectId: 1, worktree: null } }), null);
  assert.equal(shownWorktreeOf(at, { ...checking, shown: { projectId: 2, worktree: null } }), undefined);
});
