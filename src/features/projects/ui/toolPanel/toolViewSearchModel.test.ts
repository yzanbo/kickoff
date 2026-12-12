import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecentEntry } from "@/features/palette/ui";
import type { GitWorktree } from "@shared/foundation/workplace";
import { openableRecents, searchedWorktree } from "./toolViewSearchModel";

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
