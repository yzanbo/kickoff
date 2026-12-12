import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import type { GitWorktree } from "@shared/foundation/workplace";
import { openableRecents } from "./toolViewSearchModel";

const entry = (id: string, projectId: number | null, worktree?: string): RecentEntry => ({ kind: "file", id, projectId, ...(worktree ? { worktree } : {}), at: 1, weight: 1 });
const tree = (path: string, extra: Partial<GitWorktree> = {}): GitWorktree => ({ path, root: path, branch: "feat/x", head: "abc", main: false, locked: false, prunable: false, folder_missing: false, ...extra });

test("openableRecents: プロジェクトのないもの・共通のもの・片付けたワークツリーのものを除く（一覧を読む前は除かない）", () => {
  const entries = [entry("main", 1), entry("wt", 1, "/wt"), entry("gone", 1, "/gone"), entry("missing", 1, "/missing"), entry("common", 9), entry("deleted", 7), entry("nothing", null), entry("unknown", 2, "/wt2")];
  const lists = new Map<number, GitWorktree[]>([[1, [tree("/repo", { main: true }), tree("/wt"), tree("/missing", { folder_missing: true })]]]);
  const kept = openableRecents(entries, { isUserProject: (id) => id === 1 || id === 2, worktreesOf: (id) => lists.get(id) });
  assert.deepEqual(
    kept.map((e) => e.id),
    ["main", "wt", "unknown"],
  );
});
