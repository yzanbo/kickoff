import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import { aiOpenedCommitRecent, branchRecentRef, commitRecentRef, commitSubjectGroups } from "./gitPaletteModel";

const entry = (ref: ReturnType<typeof commitRecentRef>, at: number): RecentEntry => ({ ...ref, at, weight: 1 });

test("コミット・ブランチを指す形: id は番号・ブランチ名のまま（ブランチ名の / と : もそのまま）で、プロジェクトは自分の欄に持つ", () => {
  assert.deepEqual(commitRecentRef(3, "abc1234", null), { kind: "commit", id: "abc1234", projectId: 3, worktree: null });
  assert.deepEqual(branchRecentRef(3, "feat/login:x", "/wt"), { kind: "branch", id: "feat/login:x", projectId: 3, worktree: "/wt" });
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
