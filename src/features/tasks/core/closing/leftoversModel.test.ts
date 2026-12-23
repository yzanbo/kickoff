import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { TaskBranchRecord } from "@/features/tasks/core/db/taskBranches";
import { leftoverKey, leftoversOf, type LeftoverFacts } from "./leftoversModel";

const record = (name: string, patch: Partial<TaskBranchRecord> = {}): TaskBranchRecord => ({ name, tip: "a", remote: null, remote_branch: null, remote_repo: null, recorded_at: "", ...patch });
const worktree = (branch: string | null, patch: Partial<GitWorktree> = {}): GitWorktree => {
  const path = `/w/${branch ?? "loose"}`;
  return { path, root: path, branch, head: "a", main: false, locked: false, prunable: false, folder_missing: false, ...patch };
};
const main = (branch = "main") => worktree(branch, { path: "/repo", root: "/repo", main: true });

/** 残っているもの（「種類 名前」。前に使ったワークツリーは *） */
const pick = (patch: Partial<LeftoverFacts>): string[] =>
  leftoversOf({ records: [], worktrees: [main()], linkedPaths: new Set(), locals: new Set(), hidden: new Set(), foreign: new Set(), remotes: new Map(), ...patch }).map((l) =>
    l.kind === "worktree" ? `worktree ${l.worktree.path}${l.used_before ? " *" : ""}` : l.kind === "branch" ? `branch ${l.branch}` : `${leftoverKey(l)}${l.crossed === null ? "" : `（${l.crossed}）`}`,
  );

test("記録したブランチ: 取り出しているワークツリーがあればワークツリー、なければ手元のブランチとして出す。どちらもなければ出さない", () => {
  const f = { records: ["a", "b", "c"].map((name) => record(name)), worktrees: [main(), worktree("a")], locals: new Set(["main", "a", "b"]) };
  assert.deepEqual(pick(f), ["worktree /w/a *", "branch b"]);
});

test("出さない: 本体が取り出している・隠すブランチ（既定・ほかのタスクが使用中・リベースの途中）・別のリポジトリの記録。記録のないワークツリーとブランチも出さない", () => {
  const records = ["now", "hidden", "foreign"].map((name) => record(name));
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

test("手元にないブランチは、記録したときと同じ GitHub のリポジトリなら、GitHub 側だけのものとして出す。相手はいつも同じ名前で、名前の違う追いかけ先は添えるだけ", () => {
  const repo = { remote_repo: "github.com/o/r" };
  const records = [
    record("gone", repo),
    record("crossed", { ...repo, remote: "upstream", remote_branch: "develop" }),
    record("fork", { remote: "upstream", remote_branch: "fork", remote_repo: "github.com/up/r" }),
    record("here", repo),
    record("held", repo),
    record("hidden", repo),
    record("moved", { remote_repo: "github.com/o/old" }),
    record("unknown"),
  ];
  const remotes = new Map([["origin", "github.com/o/r"], ["upstream", "github.com/up/r"]]);
  const f = { records, remotes, locals: new Set(["here"]), hidden: new Set(["hidden"]), foreign: new Set(["gone", "here"]), worktrees: [main("held")] };
  // 先のコミットが手元になくても（foreign）、GitHub 側だけのものは出す。手元に同じ名前の別のブランチがあれば、どちらも出さない
  assert.deepEqual(pick(f), ["remote:origin/gone", "remote:origin/crossed（upstream/develop）", "remote:upstream/fork"]);
  assert.deepEqual(pick({ ...f, remotes: new Map([["origin", null]]) }), []);
});
