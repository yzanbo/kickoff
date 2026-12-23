// PR のブランチのワークツリー（取り出し方の決め方と、本物の git での取り出し）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { GitHubRemote } from "@shared/git/types";
import { gitRepo, bareRemote, cloneOf } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { git } from "@/foundation/core/workplace/git";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { checkoutPullMain, checkoutPullWorktree, pullCheckoutOf } from "./pullWorktree";

/** 手元の remote なので、足す環境変数のない git で取ってくる */
const remoteGit = (cwd: string) => git(cwd);

/** ワークツリーを作る関数の代わり（隣のフォルダに素の git で取り出す。置き場所と実行環境は worktrees の機能のテスト） */
const creator = (repo: string) => async (branch: string) => {
  await git(repo).run(["worktree", "add", path.join(path.dirname(repo), `wt-${branch}`), branch]);
  forgetWorktrees(repo);
  return (await listWorktrees(repo)).find((w) => w.branch === branch);
};

const remote = (name: string, repo: string, url = ""): GitHubRemote => ({ name, host: "github.com", repo, url });

test("取り出し方: 元のブランチのリポジトリを remote に持っていればそのブランチ名（大文字・小文字は問わない）、なければ pr-N", () => {
  const remotes = [remote("upstream", "acme/app"), remote("origin", "me/app")];
  assert.deepEqual(pullCheckoutOf({ number: 3, head_ref: "fix", head_repo: "Acme/App" }, remotes), { branch: "fix", remote: "upstream" });
  assert.deepEqual(pullCheckoutOf({ number: 3, head_ref: "fix", head_repo: "me/app" }, remotes), { branch: "fix", remote: "origin" });
  assert.deepEqual(pullCheckoutOf({ number: 3, head_ref: "fix", head_repo: "other/app" }, remotes), { branch: "pr-3", remote: null });
  assert.deepEqual(pullCheckoutOf({ number: 4, head_ref: "fix", head_repo: null }, remotes), { branch: "pr-4", remote: null });
});

/** 連携先の代わりの bare のリポジトリ（main と、PR の元のブランチ fix と、ほかの人の fork の PR の refs/pull/9/head） */
function setupRemote() {
  const src = gitRepo({ files: { "a.txt": "a\n" } });
  src.git("checkout", "-q", "-b", "fix");
  fs.writeFileSync(path.join(src.dir, "a.txt"), "fixed\n");
  src.git("commit", "-q", "-am", "fix");
  src.git("checkout", "-q", "main");
  const bare = bareRemote(src.dir);
  // ほかの人の fork の PR（ブランチは連携先にない。refs/pull/9/head だけがある）
  src.git("checkout", "-q", "-b", "theirs");
  fs.writeFileSync(path.join(src.dir, "b.txt"), "theirs\n");
  src.git("add", "-A");
  src.git("commit", "-q", "-m", "theirs");
  src.git("push", "-q", bare, "theirs:refs/pull/9/head");
  const theirs = src.git("rev-parse", "HEAD").trim();
  const { dir: local, git } = cloneOf(bare, path.join(tempDir(), "app"));
  return { local, theirs, git };
}

test("ワークツリー: 同じリポジトリの PR は元のブランチを追いかける同じ名前で、ほかの人の fork は pr-N で作り、2 回目はあるものを返す", async () => {
  const { local, theirs, git } = setupRemote();
  const remotes = [remote("origin", "acme/app")];

  const same = await checkoutPullWorktree(local, { number: 1, head_ref: "fix", head_repo: "acme/app" }, remotes, "origin", remoteGit, creator(local));
  assert.equal(same.branch, "fix");
  assert.equal(same.main, false);
  assert.equal(fs.readFileSync(path.join(same.path, "a.txt"), "utf8"), "fixed\n");
  assert.equal(git("rev-parse", "--abbrev-ref", "fix@{upstream}").trim(), "origin/fix");

  const fork = await checkoutPullWorktree(local, { number: 9, head_ref: "main", head_repo: "someone/app" }, remotes, "origin", remoteGit, creator(local));
  assert.equal(fork.branch, "pr-9");
  assert.equal(git("rev-parse", "pr-9").trim(), theirs);
  assert.ok(fs.existsSync(path.join(fork.path, "b.txt")));

  const again = await checkoutPullWorktree(local, { number: 1, head_ref: "fix", head_repo: "acme/app" }, remotes, "origin", remoteGit, creator(local));
  assert.equal(again.path, same.path);
});

test("ワークツリー: そのブランチを本体で取り出していれば本体を返す（作らない）", async () => {
  const { local, git } = setupRemote();
  git("checkout", "-q", "fix");
  const found = await checkoutPullWorktree(local, { number: 1, head_ref: "fix", head_repo: "acme/app" }, [remote("origin", "acme/app")], "origin", remoteGit, creator(local));
  assert.equal(found.main, true);
});

test("本体に取り出す: 本体のブランチを PR のブランチ（ほかの人の fork は pr-N）に切り替え、ほかのワークツリーで取り出しているブランチは断る", async () => {
  const { local, theirs, git } = setupRemote();
  const remotes = [remote("origin", "acme/app")];

  assert.equal(await checkoutPullMain(local, { number: 9, head_ref: "main", head_repo: "someone/app" }, remotes, "origin", remoteGit), "pr-9");
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD").trim(), "pr-9");
  assert.equal(git("rev-parse", "HEAD").trim(), theirs);
  // もう本体で取り出していれば、そのまま
  assert.equal(await checkoutPullMain(local, { number: 9, head_ref: "main", head_repo: "someone/app" }, remotes, "origin", remoteGit), "pr-9");

  await checkoutPullWorktree(local, { number: 1, head_ref: "fix", head_repo: "acme/app" }, remotes, "origin", remoteGit, creator(local));
  await assert.rejects(checkoutPullMain(local, { number: 1, head_ref: "fix", head_repo: "acme/app" }, remotes, "origin", remoteGit), /ワークツリー.*本体には取り出せません/);
  assert.equal(git("rev-parse", "--abbrev-ref", "HEAD").trim(), "pr-9");
});

test("大文字・小文字だけ違うブランチが手元にあれば、それを PR のものとして使わずに断る", async () => {
  const { local, git } = setupRemote();
  git("branch", "Fix", "main");
  const pr = { number: 1, head_ref: "fix", head_repo: "acme/app" };
  await assert.rejects(checkoutPullWorktree(local, pr, [remote("origin", "acme/app")], "origin", remoteGit, creator(local)), /「fix」は、いまあるブランチ「Fix」と大文字・小文字だけが違います[\s\S]*名前を変えてから/);
  await assert.rejects(checkoutPullMain(local, pr, [remote("origin", "acme/app")], "origin", remoteGit), /大文字・小文字だけ/);
  assert.equal(git("branch", "--show-current").trim(), "main");
});
