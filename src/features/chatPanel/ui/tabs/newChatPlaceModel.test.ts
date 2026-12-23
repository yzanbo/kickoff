import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { makeWorktree } from "@shared/foundation/testing/data";
import { draftPlaceOf, placeChipOf, placeOfDraft, startPlaceOf } from "./newChatPlaceModel";

const base: WorktreeBase = { kind: "branch", ref: "refs/heads/base" };

test("選んだ作業場所は、下書きに残して開き直しても、選んだ元ごと同じ", () => {
  const places: WorkplaceChoice[] = [{ kind: "main" }, { kind: "existing", path: "/wt" }, { kind: "new", branch: "feat/x", base }, { kind: "new", branch: "feat/x", base: null }];
  for (const place of places) assert.deepEqual(placeOfDraft(draftPlaceOf(place)), place);
  // 選び直したら、前に選んだほうの項目も書き換える（省くと、前の値が残る）
  assert.deepEqual(Object.keys(draftPlaceOf({ kind: "main" })), ["worktree", "newWorktree"]);
});

test("送るときに、新しいワークツリーの名前と元を渡す。本体なら何も渡さない", () => {
  assert.deepEqual(startPlaceOf({ kind: "new", branch: "feat/x", base }), { new_worktree_branch: "feat/x", new_worktree_base: base });
  assert.deepEqual(startPlaceOf({ kind: "existing", path: "/wt" }), { worktree_path: "/wt" });
  assert.deepEqual(startPlaceOf({ kind: "main" }), {});
});

test("選んだワークツリーが手元の一覧にない間も、チップは本体と出さずワークツリーと出す", () => {
  const list = [makeWorktree("/repo", { main: true })];
  assert.deepEqual(placeChipOf({ kind: "existing", path: "/repo-worktrees/feat-x" }, undefined, list), { kind: "worktree", name: "feat-x" });
  // プロジェクトのフォルダがリポジトリの中（web）でも、中のフォルダの名前にしない
  const inner = [makeWorktree("/repo/web", { root: "/repo", main: true })];
  assert.deepEqual(placeChipOf({ kind: "existing", path: "/repo-worktrees/feat-x/web" }, undefined, inner), { kind: "worktree", name: "feat-x" });
  assert.deepEqual(placeChipOf({ kind: "existing", path: "/wt" }, { main: false, branch: "feat/x", root: "/wt" }, list), { kind: "worktree", name: "feat/x" });
  assert.deepEqual(placeChipOf({ kind: "main" }, { main: true, branch: "main", root: "/repo" }, list), { kind: "main", name: "main" });
  assert.deepEqual(placeChipOf({ kind: "main" }, undefined, list), { kind: "main", name: "" });
  assert.deepEqual(placeChipOf({ kind: "new", branch: "feat/y", base }, undefined, list), { kind: "new", name: "feat/y" });
});
