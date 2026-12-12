import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitRefs } from "@shared/git/types";
import { makeWorktree } from "@shared/foundation/testing/data";
import { branchPick, groupBranches, pickedBranchOf } from "./refGroups";

const branch = (name: string, current = false): GitRefs["branches"][number] => ({ name, hash: name, current, upstream: null, ahead: 0, behind: 0, worktree: null });

test("groupBranches: 本体で取り出しているブランチを先頭に、ワークツリーで取り出しているブランチはワークツリーの行へ分ける", () => {
  const branches = [branch("a"), branch("feature/x"), branch("main", true), branch("topic")];
  const worktrees = [makeWorktree("/repo", { branch: "main", main: true }), makeWorktree("/repo-worktrees/feature-x", { branch: "feature/x" }), makeWorktree("/repo-worktrees/detached", { branch: null })];
  const all = groupBranches(branches, worktrees, () => true);
  assert.deepEqual(all.main.map((b) => b.name), ["main", "a", "topic"]);
  assert.deepEqual(
    all.worktrees.map((r) => [r.worktree.path, r.branch?.name]),
    [
      ["/repo-worktrees/feature-x", "feature/x"],
      ["/repo-worktrees/detached", undefined],
    ],
  );
  // 絞り込み（ワークツリーはブランチ名、ブランチがなければフォルダで）
  const filtered = groupBranches(branches, worktrees, (name) => name.includes("x"));
  assert.deepEqual(filtered.main.map((b) => b.name), []);
  assert.deepEqual(filtered.worktrees.map((r) => r.worktree.path), ["/repo-worktrees/feature-x"]);
  // ワークツリーの一覧がまだなければ、すべて本体に
  assert.deepEqual(groupBranches(branches, [], () => true).main.map((b) => b.name), ["a", "feature/x", "main", "topic"]);
});

test("branchPick: ワークツリーで取り出しているブランチはワークツリーの行（その HEAD）、ほかはブランチの行。ないブランチは null", () => {
  const branches = [branch("main", true), branch("feature/x"), branch("topic")];
  const worktrees = [makeWorktree("/repo", { branch: "main", main: true }), makeWorktree("/repo-worktrees/feature-x", { branch: "feature/x", head: "head-x" })];
  assert.deepEqual(branchPick("feature/x", branches, worktrees), { key: "worktree:/repo-worktrees/feature-x", hash: "head-x" });
  // 本体で取り出しているブランチ・どこにも取り出していないブランチはブランチの行
  assert.deepEqual(branchPick("main", branches, worktrees), { key: "branch:main", hash: "main" });
  assert.deepEqual(branchPick("topic", branches, worktrees), { key: "branch:topic", hash: "topic" });
  assert.equal(branchPick("gone", branches, worktrees), null);
});

test("pickedBranchOf: 押した行がブランチ・ワークツリーの行で、表でもそのコミットを選んでいる間だけ、そのブランチ", () => {
  const branches = [branch("main", true), branch("feature/x")];
  const worktrees = [makeWorktree("/repo", { branch: "main", main: true }), makeWorktree("/repo-worktrees/feature-x", { branch: "feature/x", head: "head-x" })];
  assert.equal(pickedBranchOf("branch:main", "main", branches, worktrees), "main");
  assert.equal(pickedBranchOf("worktree:/repo-worktrees/feature-x", "head-x", branches, worktrees), "feature/x");
  // 表でほかのコミットを選んだ・タグの行・何も押していない
  assert.equal(pickedBranchOf("branch:main", "other", branches, worktrees), null);
  assert.equal(pickedBranchOf("tag:v1", "main", branches, worktrees), null);
  assert.equal(pickedBranchOf(null, "main", branches, worktrees), null);
});
