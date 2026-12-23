// ワークツリーを消すと失うものの数え方（一時の Git で確かめる）: git の失敗と 0 件を分け、一緒に消すブランチ・ブランチから外れたコミットを正しく数える
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { leftoversIn, lossOf } from "./loss";

const count = (n: number) => ({ ok: true, count: n });

/** main に 1 コミットのリポジトリと、feat/a のワークツリー（コミット 1 つ） */
async function repoWithWorktree() {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const wt = path.join(tempDir(), "a");
  git("worktree", "add", "-q", "-b", "feat/a", wt);
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "a だけのコミット");
  const find = async (branch: string | null) => (await listWorktrees(dir, { fresh: true })).find((w) => !w.main && w.branch === branch)!;
  return { dir, git, wt, find };
}

test("lossOf: 同じコミットを指すブランチは、片方だけ消すなら 0 件、両方消すなら 1 件失う", async () => {
  const { dir, git, find } = await repoWithWorktree();
  git("branch", "feat/b", "feat/a");
  const worktree = await find("feat/a");
  assert.deepEqual((await lossOf(dir, worktree, { hasRemote: false })).only_here, count(0));
  assert.deepEqual((await lossOf(dir, worktree, { hasRemote: false, also: { branches: ["feat/b"], remotes: [] } })).only_here, count(1));
});

test("lossOf: ブランチから外れていれば、いまのコミットから数え、タグ・ブランチ・リモートにあるものは失わない", async () => {
  const { dir, git, wt, find } = await repoWithWorktree();
  gitIn(wt)("checkout", "-q", "--detach");
  assert.deepEqual((await lossOf(dir, await find(null), { hasRemote: false })).only_here, count(0));
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "どのブランチにもない");
  const loss = await lossOf(dir, await find(null), { hasRemote: false });
  assert.deepEqual([loss.detached, loss.only_here, loss.tip], [true, count(1), gitIn(wt)("rev-parse", "HEAD").trim()]);
  // 消す確認と全変更は「このブランチの」コミットとして出すので、外れていれば数えない
  assert.equal(leftoversIn(loss).only_here, 0);
  git("tag", "keep", loss.tip!);
  assert.deepEqual((await lossOf(dir, await find(null), { hasRemote: false })).only_here, count(0));
});

test("lossOf: プッシュしていないコミットはリモートがあるときだけ数え、一度でもプッシュしたかも返す", async () => {
  const { dir, git, wt, find } = await repoWithWorktree();
  const none = await lossOf(dir, await find("feat/a"), { hasRemote: false });
  assert.deepEqual([none.unpushed, none.only_here, none.pushed], [count(0), count(1), false]);
  git("remote", "add", "origin", bareRemote());
  gitIn(wt)("push", "-q", "-u", "origin", "feat/a");
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "まだ送っていない");
  const loss = await lossOf(dir, await find("feat/a"), { hasRemote: true });
  assert.deepEqual([loss.unpushed, loss.only_here, loss.pushed], [count(1), count(1), true]);
  // 一緒に消すリモートのブランチも除ける
  assert.deepEqual((await lossOf(dir, await find("feat/a"), { hasRemote: true, also: { branches: [], remotes: ["origin/feat/a"] } })).only_here, count(2));
});

test("lossOf: git が失敗したら 0 件とせず、数えられなかったことを返す（おおよその数は 0）", async () => {
  const { dir, find } = await repoWithWorktree();
  const worktree = await find("feat/a");
  const nowhere = await lossOf(tempDir(), worktree, { hasRemote: true });
  assert.deepEqual([nowhere.only_here.ok, nowhere.unpushed.ok, nowhere.tip], [false, false, null]);
  // 索引を壊すと、変更があるかを git が答えられない
  fs.writeFileSync(gitIn(worktree.root)("rev-parse", "--path-format=absolute", "--git-path", "index").trim(), "壊れた索引");
  const unread = await lossOf(dir, worktree, { hasRemote: false });
  assert.deepEqual([unread.changes.ok, leftoversIn(unread).changes], [false, 0]);
  // フォルダがない・別のものに替わっているなら、失う変更はない
  fs.rmSync(worktree.root, { recursive: true });
  assert.deepEqual((await lossOf(dir, worktree, { hasRemote: false })).changes, count(0));
  gitRepo({ dir: worktree.root });
  fs.writeFileSync(path.join(worktree.root, "mine.txt"), "x");
  assert.deepEqual((await lossOf(dir, worktree, { hasRemote: false })).changes, count(0));
});

test("lossOf: マージ済みの PR のコミットまでは、失うものにもプッシュしていないものにも数えない。手元にないコミットを渡しても、数えられる", async () => {
  const { dir, git, wt, find } = await repoWithWorktree();
  git("remote", "add", "origin", bareRemote());
  const head = gitIn(wt)("rev-parse", "HEAD").trim();
  const also = { branches: [], remotes: [], merged: [head, "1".repeat(40)] };
  const merged = await lossOf(dir, await find("feat/a"), { hasRemote: true, also });
  assert.deepEqual([merged.only_here, merged.unpushed], [count(0), count(0)]);
  gitIn(wt)("commit", "-q", "--allow-empty", "-m", "マージのあとに足した");
  const added = await lossOf(dir, await find("feat/a"), { hasRemote: true, also });
  assert.deepEqual([added.only_here, added.unpushed], [count(1), count(1)]);
});
