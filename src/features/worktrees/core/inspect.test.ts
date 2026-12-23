// AI に選んでもらうワークツリーの一覧の文
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktree } from "@shared/foundation/testing/data";
import { worktreeNames } from "./inspect";

const list = [
  makeWorktree("/r/app", { main: true, branch: "main" }),
  makeWorktree("/r/app-worktrees/feat-x/web", { root: "/r/app-worktrees/feat-x", branch: "feat/x" }),
  makeWorktree("/r/app-worktrees/detached", { branch: null }),
];

test("worktreeNames: 本体を除いたブランチの名前（ブランチがなければフォルダ）。なければ「（なし）」", () => {
  assert.equal(worktreeNames(list), "feat/x、/r/app-worktrees/detached");
  assert.equal(worktreeNames(list.slice(0, 1)), "（なし）");
});
