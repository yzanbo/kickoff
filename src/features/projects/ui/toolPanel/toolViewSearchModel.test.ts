import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import { makeProject } from "@shared/projects/testing";
import type { RecentEntry } from "@/features/palette/ui";
import { openableRecents, projectRecents, recentProjectIds, searchedWorktree } from "./toolViewSearchModel";

const entry = (id: string, projectId: number | null, worktree?: string): RecentEntry => ({ kind: "file", id, projectId, ...(worktree ? { worktree } : {}), at: 1, weight: 1 });
const tree = (path: string, extra: Partial<GitWorktree> = {}): GitWorktree => ({ path, root: path, branch: "feat/x", head: "abc", main: false, locked: false, prunable: false, folder_missing: false, ...extra });
const projects = new Map([makeProject(1), makeProject(2), makeProject(9, { kind: "common" })].map((p) => [p.id, p]));

test("projectRecents: 最近開いたものをプロジェクトと組にする（プロジェクトのないもの・もうないプロジェクトのものは除き、新しい順のまま）", () => {
  const paired = projectRecents([entry("a", 2), entry("none", null), entry("deleted", 7), entry("b", 1)], (id) => projects.get(id));
  assert.deepEqual(
    paired.map((r) => [r.entry.id, r.project.id]),
    [
      ["a", 2],
      ["b", 1],
    ],
  );
});

test("openableRecents: 共通のもの・片付けたワークツリーのものを除く（一覧を読む前は除かない）", () => {
  const entries = [entry("main", 1), entry("wt", 1, "/wt"), entry("gone", 1, "/gone"), entry("missing", 1, "/missing"), entry("common", 9), entry("unknown", 2, "/wt2")];
  const lists = new Map<number, GitWorktree[]>([[1, [tree("/repo", { main: true }), tree("/wt"), tree("/missing", { folder_missing: true })]]]);
  const kept = openableRecents(
    projectRecents(entries, (id) => projects.get(id)),
    (id) => lists.get(id),
  );
  assert.deepEqual(
    kept.map((r) => r.entry.id),
    ["main", "wt", "unknown"],
  );
});

test("recentProjectIds: 探しているプロジェクトを先に、最近開いたもののプロジェクトを 1 つずつ", () => {
  const recents = projectRecents([entry("a", 2), entry("b", 1), entry("c", 2)], (id) => projects.get(id));
  assert.deepEqual(recentProjectIds(recents, projects.get(1)), [1, 2]);
  assert.deepEqual(recentProjectIds(recents), [2, 1]);
  assert.deepEqual(recentProjectIds([], null), []);
});

test("searchedWorktree: 中身の作業場所を宣言した別ウィンドウはそれ、本体はこのウィンドウのツールパネル、ほかの別ウィンドウは聞いた作業場所（届くまで分からない）", () => {
  // チャット・ファイル・変更・ツールパネルの別ウィンドウ（本体の作業場所を宣言したら、ツールパネルがワークツリーを見ていても本体）
  assert.equal(searchedWorktree({ popout: true, declared: "/wt", local: undefined, asked: undefined }), "/wt");
  assert.equal(searchedWorktree({ popout: true, declared: null, local: "/other", asked: "/other" }), null);
  // 本体のウィンドウ（本体は null）
  assert.equal(searchedWorktree({ popout: false, declared: undefined, local: "/wt", asked: undefined }), "/wt");
  assert.equal(searchedWorktree({ popout: false, declared: undefined, local: undefined, asked: undefined }), null);
  // ノート・ターミナルなどの別ウィンドウ（このウィンドウのツールパネルの作業場所は読まない）
  assert.equal(searchedWorktree({ popout: true, declared: undefined, local: undefined, asked: undefined }), undefined);
  assert.equal(searchedWorktree({ popout: true, declared: undefined, local: "/stale", asked: "/wt" }), "/wt");
  assert.equal(searchedWorktree({ popout: true, declared: undefined, local: "/stale", asked: null }), null);
});
