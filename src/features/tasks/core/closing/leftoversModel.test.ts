import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { TaskBranchRecord } from "@/features/tasks/core/db/taskBranches";
import { leftoversOf, type LeftoverFacts } from "./leftoversModel";

const record = (name: string): TaskBranchRecord => ({ name, tip: "a", remote: null, remote_branch: null, remote_repo: null, recorded_at: "" });
const worktree = (branch: string | null, patch: Partial<GitWorktree> = {}): GitWorktree => {
  const path = `/w/${branch ?? "loose"}`;
  return { path, root: path, branch, head: "a", main: false, locked: false, prunable: false, folder_missing: false, ...patch };
};
const main = (branch = "main") => worktree(branch, { path: "/repo", root: "/repo", main: true });

/** 残っているもの（「種類 名前」。前に使ったワークツリーは *） */
const pick = (patch: Partial<LeftoverFacts>): string[] =>
  leftoversOf({ records: [], worktrees: [main()], linkedPaths: new Set(), locals: new Set(), hidden: new Set(), foreign: new Set(), ...patch }).map((l) =>
    l.kind === "worktree" ? `worktree ${l.worktree.path}${l.used_before ? " *" : ""}` : `branch ${l.branch}`,
  );

test("記録したブランチ: 取り出しているワークツリーがあればワークツリー、なければ手元のブランチとして出す。どちらもなければ出さない", () => {
  const f = { records: ["a", "b", "c"].map(record), worktrees: [main(), worktree("a")], locals: new Set(["main", "a", "b"]) };
  assert.deepEqual(pick(f), ["worktree /w/a *", "branch b"]);
});

test("出さない: 本体が取り出している・隠すブランチ（既定・ほかのタスクが使用中・リベースの途中）・別のリポジトリの記録。記録のないワークツリーとブランチも出さない", () => {
  const records = ["now", "hidden", "foreign"].map(record);
  const locals = new Set(["now", "hidden", "foreign", "other"]);
  const [hidden, foreign] = [new Set(["hidden"]), new Set(["foreign"])];
  assert.deepEqual(pick({ records, locals, hidden, foreign, worktrees: [main("now")] }), []);
  assert.deepEqual(pick({ records, locals, hidden, foreign, worktrees: [main("now"), worktree("hidden"), worktree("foreign"), worktree("other")] }), []);
});

test("つないだチャットが使っているワークツリーは、記録がなくても・外れていても・隠すブランチでも出す。同じブランチは二度出さない", () => {
  const worktrees = [main(), worktree("a"), worktree(null), worktree("develop")];
  const linkedPaths = new Set([null, "/w/a", "/w/loose", "/w/develop", "/repo"]);
  const f = { worktrees, linkedPaths, records: [record("a"), record("develop")], locals: new Set(["a", "develop"]), hidden: new Set(["develop"]) };
  assert.deepEqual(pick(f), ["worktree /w/a", "worktree /w/loose", "worktree /w/develop"]);
});
