// 作業場所の共通の読み取り（本物の git で）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { OUTSIDE } from "@shared/foundation/tracking";
import { ancestry, assertBranchName, branchTrackingOf, changedCount, currentBranch, gitCommonDir, gitPrefix, hasRef, headSha, isAncestor, isGitWorkTree, isIgnored, isTracked, readRemotes, readStashes, repoTop, trackingOf } from "./reads";

test("trackingOf・readRemotes: 名前に「/」を含む remote と、その中のブランチに分ける（追いかけていなければ null）", async () => {
  const origin = gitRepo({ files: { "a.txt": "a\n" } });
  const { dir, git } = gitRepo({ dir: tempDir() });
  git("remote", "add", "team/origin", origin.dir);
  git("fetch", "-q", "team/origin");
  git("switch", "-q", "-c", "feat/x", "--track", "team/origin/main");
  assert.deepEqual(await trackingOf(dir, "feat/x"), { remote: "team/origin", branch: "main", gone: false });
  git("switch", "-q", "-c", "local");
  assert.equal(await trackingOf(dir, "local"), null);
  assert.deepEqual(await readRemotes(dir), [{ name: "team/origin", url: origin.dir, host: null }]);
  // URL からホストを読む（部分クローンの絞り方の付いた行も）
  git("remote", "add", "gh", "git@GitHub.com:me/app.git");
  git("config", "remote.gh.partialclonefilter", "blob:none");
  assert.deepEqual((await readRemotes(dir)).find((r) => r.name === "gh"), { name: "gh", url: "git@GitHub.com:me/app.git", host: "github.com" });
});

test("trackingOf: リモートから消えたあとの設定は gone で返し、手元のブランチ・URL を追いかけているときは null", async () => {
  const origin = gitRepo({ files: { "a.txt": "a\n" } });
  origin.git("branch", "develop");
  origin.git("branch", "feat");
  const { dir, git } = gitRepo({ dir: tempDir() });
  git("remote", "add", "team/origin", origin.dir);
  git("fetch", "-q", "team/origin");
  git("switch", "-q", "-c", "feat", "--track", "team/origin/feat");
  git("branch", "-q", "--track", "crossed", "team/origin/develop");
  git("branch", "-q", "--track", "local", "feat");
  git("branch", "-q", "--no-track", "none");
  git("branch", "-q", "--no-track", "fork");
  git("config", "branch.fork.remote", "https://example.com/a/b.git");
  git("config", "branch.fork.merge", "refs/heads/main");
  assert.deepEqual(await trackingOf(dir, "feat"), { remote: "team/origin", branch: "feat", gone: false });
  assert.deepEqual(await trackingOf(dir, "crossed"), { remote: "team/origin", branch: "develop", gone: false });
  for (const name of ["local", "none", "fork", "missing"]) assert.equal(await trackingOf(dir, name), null, name);

  origin.git("branch", "-D", "feat");
  git("fetch", "-q", "--prune", "team/origin");
  assert.deepEqual(await trackingOf(dir, "feat"), { remote: "team/origin", branch: "feat", gone: true });
  await assert.rejects(trackingOf(tempDir(), "feat"));
});

test("branchTrackingOf: リモートの一覧にない場所（fork の URL・消したリモート）と refs/pull は OUTSIDE、取ってくる範囲の外は gone の追いかけ先", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("remote", "add", "-t", "main", "narrow", "https://example.com/a/b.git");
  const trackingIn = async (remote: string, ref: string, branch = "feat.x") => {
    git("branch", "-f", branch);
    git("config", `branch.${branch}.remote`, remote);
    git("config", `branch.${branch}.merge`, ref);
    return branchTrackingOf(dir, branch);
  };
  assert.equal(await trackingIn("https://example.com/you/b.git", "refs/heads/feat.x"), OUTSIDE);
  assert.equal(await trackingIn("removed", "refs/heads/feat.x"), OUTSIDE);
  assert.equal(await trackingIn("narrow", "refs/pull/9/head"), OUTSIDE);
  git("config", "--add", "remote.narrow.fetch", "+refs/pull/*/head:refs/remotes/narrow/pull/*");
  assert.equal(await trackingIn("narrow", "refs/pull/9/head"), OUTSIDE);
  assert.deepEqual(await trackingIn("narrow", "refs/heads/feat.x"), { remote: "narrow", branch: "feat.x", gone: true });
  // リモートと同じリポジトリの URL を直に追いかけている（git push -u <URL>）。2 つのリモートに当たれば決めない
  for (const url of ["https://example.com/a/b.git", "git@example.com:A/b"]) assert.deepEqual(await trackingIn(url, "refs/heads/feat.x"), { remote: "narrow", branch: "feat.x", gone: true }, url);
  assert.equal(await trackingIn("https://example.com/a/b.git", "refs/pull/9/head"), OUTSIDE);
  git("remote", "add", "twin", "git@example.com:a/b.git");
  assert.equal(await trackingIn("https://example.com/a/b.git", "refs/heads/feat.x"), OUTSIDE);
  assert.equal(await trackingIn(".", "refs/tags/v1"), null);
  assert.equal(await branchTrackingOf(dir, "main"), null);
});

test("readStashes・changedCount: 退避を新しい順に読み、変更の数を数える（scope でその中だけ）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "sub/b.txt": "b\n" } });
  assert.equal(await changedCount(dir), 0);
  fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
  fs.writeFileSync(path.join(dir, "sub/b.txt"), "changed\n");
  fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
  assert.equal(await changedCount(dir), 3);
  assert.equal(await changedCount(dir, { scope: "sub" }), 1);
  // まだ Git にないファイルを出さない設定でも数える（消すと失うものを 0 件と取り違えない）
  git("config", "status.showUntrackedFiles", "no");
  assert.equal(await changedCount(dir), 3);
  git("stash", "push", "-q", "-m", "first", "--", "a.txt");
  git("stash", "push", "-q", "-m", "second", "--", "sub/b.txt");
  const stashes = await readStashes(dir);
  assert.deepEqual(
    stashes.map((s) => [s.ref, s.message]),
    [
      ["stash@{0}", "On main: second"],
      ["stash@{1}", "On main: first"],
    ],
  );
  assert.match(stashes[0].sha, /^[0-9a-f]{40}$/);
});

test("参照・ブランチ・先祖・追跡・無視・リポジトリの場所を読む（Git でなければ false・null）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", ".gitignore": "out/\n", "app/web/x.txt": "x\n" } });
  const first = (await headSha(dir))!;
  assert.match(first, /^[0-9a-f]{40}$/);
  assert.equal(await hasRef(dir, "refs/heads/main"), true);
  assert.equal(await hasRef(dir, "refs/heads/none"), false);
  assert.equal(await currentBranch(dir), "main");
  fs.writeFileSync(path.join(dir, "a.txt"), "b\n");
  git("commit", "-qam", "second");
  assert.equal(await isAncestor(dir, first, "HEAD"), true);
  assert.equal(await isAncestor(dir, "HEAD", first), false);
  git("switch", "-q", "--detach", first);
  assert.equal(await currentBranch(dir), null);
  assert.equal(await isTracked(dir, "a.txt"), true);
  assert.equal(await isTracked(dir, "none.txt"), false);
  assert.equal(await isIgnored(dir, "out/y.txt"), true);
  assert.equal(await isIgnored(dir, "a.txt"), false);
  const real = fs.realpathSync(dir);
  assert.equal(await repoTop(path.join(dir, "app/web")), real);
  assert.equal(await gitPrefix(path.join(dir, "app/web")), "app/web");
  assert.equal(await gitCommonDir(path.join(dir, "app")), path.join(real, ".git"));
  assert.equal(await isGitWorkTree(dir), true);

  const plain = tempDir();
  assert.equal(await isGitWorkTree(plain), false);
  assert.equal(await headSha(plain), null);
  assert.equal(await repoTop(plain), null);
  assert.equal(await gitPrefix(plain), null);
  assert.equal(await currentBranch(plain), null);
});

test("currentBranch: まだコミットがなくても・同じ名前のタグがあっても、ブランチの名前を返す", async () => {
  const dir = tempDir();
  execFileSync("git", ["init", "-q", "-b", "feat/x", dir]);
  assert.equal(await currentBranch(dir), "feat/x");
  const { dir: tagged, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("tag", "main");
  assert.equal(await currentBranch(tagged), "main");
});

test("assertBranchName: git の決まりに合わない名前と「-」で始まる名前を断る", async () => {
  await assertBranchName("feat/x");
  await assert.rejects(assertBranchName("bad..name"), /使えない文字/);
  await assert.rejects(assertBranchName("-x"), /使えない文字/);
});

test("ancestry: 含む・含まないと、どちらかのコミットがなくて調べられないのを分ける", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("branch", "old");
  git("commit", "-q", "--allow-empty", "-m", "2");
  assert.equal(await ancestry(dir, "old", "main"), true);
  assert.equal(await ancestry(dir, "main", "old"), false);
  assert.equal(await ancestry(dir, "f".repeat(40), "main"), null);
});
