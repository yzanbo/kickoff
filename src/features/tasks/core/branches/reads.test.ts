// ブランチの記録のための読み取り（本物の git で）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { branchIn, gitHubRepoKey, readBranch, readDrift, sameRepo } from "./reads";

const repoWithRemote = () => {
  const r = gitRepo({ dir: tempDir({ real: true }), files: { "a.txt": "a\n" } });
  r.git("remote", "add", "origin", "https://x-token:secret@github.com/Me/App.git");
  return r;
};

test("readBranch: 先・追いかけ先・リポジトリを読む。ない・Git でないなら名前だけ。相手のリポジトリは、追いかけ先が別の名前でも origin", async () => {
  const { dir, git } = repoWithRemote();
  git("branch", "feat");
  const tip = git("rev-parse", "feat").trim();
  const repo = "github.com/me/app";
  assert.deepEqual(await readBranch(dir, "feat"), { name: "feat", tip, tracking: null, repo });
  git("remote", "add", "fork", "git@github.com:other/app.git");
  git("config", "branch.feat.remote", "fork");
  git("config", "branch.feat.merge", "refs/heads/develop");
  assert.deepEqual(await readBranch(dir, "feat"), { name: "feat", tip, tracking: { remote: "fork", branch: "develop" }, repo });
  git("config", "branch.feat.merge", "refs/heads/feat");
  assert.equal((await readBranch(dir, "feat")).repo, "github.com/other/app");
  // ほかの人の fork の URL を追いかけている（gh pr checkout）: URL は記録せず、origin のものともみなさない
  git("config", "branch.feat.remote", "https://x-token:secret@github.com/you/app.git");
  assert.deepEqual(await readBranch(dir, "feat"), { name: "feat", tip, tracking: null, repo: null });
  const nameOnly = (name: string) => ({ name, tip: null, tracking: null, repo: null });
  assert.deepEqual(await readBranch(dir, "gone"), nameOnly("gone"));
  // 「deep」はないが「deep/x」はあるとき、別のブランチを読まない
  git("branch", "deep/x");
  assert.deepEqual(await readBranch(dir, "deep"), nameOnly("deep"));
  assert.deepEqual(await readBranch(tempDir(), "feat"), nameOnly("feat"));
});

test("gitHubRepoKey: トークンを落として小文字でそろえる。GitHub でなければ null", () => {
  assert.deepEqual(["https://t:s@github.com/Me/App.git", "git@github.com:me/app.git", "https://gitlab.com/me/app.git", "/tmp/app.git"].map(gitHubRepoKey), ["github.com/me/app", "github.com/me/app", null, null]);
});

test("branchIn・sameRepo: フォルダがなければ一覧の行、行もなければ最後に作業したブランチ。外れていれば null", async () => {
  const { dir, git } = repoWithRemote();
  const wt = path.join(tempDir({ real: true }), "wt");
  git("worktree", "add", "-q", "-b", "feat", wt);
  assert.equal(await branchIn(dir, wt, "old"), "feat");
  assert.deepEqual([await sameRepo(wt, dir), await sameRepo(gitRepo({ files: { "b.txt": "b\n" } }).dir, dir), await sameRepo(tempDir(), dir)], [true, false, false]);
  fs.rmSync(wt, { recursive: true });
  assert.deepEqual([await branchIn(dir, wt, "old"), await sameRepo(wt, dir)], ["feat", false]);
  git("worktree", "prune");
  assert.equal(await branchIn(dir, wt, "old"), "old");
  git("worktree", "add", "-q", "--detach", wt);
  assert.equal(await branchIn(dir, wt, "old"), null);
});

test("branchIn: .git を失ったフォルダが別のリポジトリの中にあっても、外側のブランチを読まない", async () => {
  const { dir, git } = repoWithRemote();
  const outer = gitRepo({ dir: tempDir({ real: true }), files: { "b.txt": "b\n" }, });
  const wt = path.join(outer.dir, "wt");
  git("worktree", "add", "-q", "-b", "feat", wt);
  fs.rmSync(path.join(wt, ".git"));
  assert.equal(await branchIn(dir, wt, "old"), "feat");
});

test("readDrift: 続きの作業・履歴の分かれたもの・取り込み済みを見分ける（既定のブランチの名前は、リモートの HEAD からも読む）", async () => {
  const { dir, git } = repoWithRemote();
  const commit = (message: string) => {
    git("commit", "-q", "--allow-empty", "-m", message);
    return git("rev-parse", "HEAD").trim();
  };
  const base = git("rev-parse", "HEAD").trim();
  git("switch", "-q", "-c", "feat");
  const [first, second] = [commit("1"), commit("2")];
  git("switch", "-q", "-c", "apart", base);
  const apart = commit("別の作業");
  git("switch", "-q", "main");
  const drift = (recorded: string | null, now: string | null) => readDrift(dir, recorded, now);
  assert.deepEqual(await Promise.all([drift(first, first), drift(first, second), drift(first, apart), drift(null, second), drift("0".repeat(39) + "1", second)]), ["same", "added", "other", "unknown", "unknown"]);
  // 記録した先が既定のブランチ（develop）に取り込まれていれば、同じ名前で始めた別の作業かもしれない
  git("update-ref", "refs/remotes/origin/develop", first);
  assert.equal(await drift(first, second), "added");
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/develop");
  assert.equal(await drift(first, second), "other");
});
