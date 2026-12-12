import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import { aiOpenedCommitRecent, branchRecentRef, commitRecentRef, commitSubjectGroups, refNameOf } from "./gitPaletteModel";

const entry = (ref: ReturnType<typeof commitRecentRef>, at: number): RecentEntry => ({ ...ref, at, weight: 1 });

test("コミット・ブランチを指す形: id にプロジェクトを入れ、後ろから番号・ブランチ名を読める（ブランチ名の / もそのまま）", () => {
  const commit = commitRecentRef(3, "abc1234", null);
  assert.deepEqual(commit, { kind: "commit", id: "3:abc1234", projectId: 3, worktree: null });
  assert.equal(refNameOf(commit), "abc1234");
  const branch = branchRecentRef(3, "feat/login:x", "/wt");
  assert.equal(branch.kind, "branch");
  assert.equal(refNameOf(branch), "feat/login:x");
});

test("commitSubjectGroups: 最近開いたコミットを、プロジェクトと作業場所ごとにまとめる（最近開いた順の初めの組から）", () => {
  const groups = commitSubjectGroups([
    entry(commitRecentRef(1, "a1", null), 5),
    entry(commitRecentRef(1, "b2", "/wt"), 4),
    entry(commitRecentRef(1, "c3", null), 3),
    entry(commitRecentRef(2, "d4", null), 2),
  ]);
  assert.deepEqual(groups, [
    { projectId: 1, worktree: null, hashes: ["a1", "c3"] },
    { projectId: 1, worktree: "/wt", hashes: ["b2"] },
    { projectId: 2, worktree: null, hashes: ["d4"] },
  ]);
});

test("aiOpenedCommitRecent: AI が開いたコミットは、開いたチャットの作業場所のコミットとして載せる（ほかの種類は null）", () => {
  assert.deepEqual(aiOpenedCommitRecent({ kind: "commit", project_id: 4, worktree: "/wt", hash: "abc123", path: "a.ts", lineage: [] }), commitRecentRef(4, "abc123", "/wt"));
  assert.equal(aiOpenedCommitRecent({ kind: "diff", project_id: 4, worktree: null, path: null, place: null, lineage: [] }), null);
});
