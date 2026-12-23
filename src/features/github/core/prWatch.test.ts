// ワークツリーの PR の知らせの組み立て（純粋な関数）と、見張るプロジェクトの選び方
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { testStore } from "@/app/core/testing/testStore";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import type { GitWorktree } from "@shared/foundation/workplace";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { BranchPullRequest } from "./pulls";
import { noticesFor, WorktreePrWatch } from "./prWatch";

const worktree = (branch: string | null, extra: Partial<GitWorktree> = {}) => makeWorktree(`/w/${branch}`, { branch, head: "abc", ...extra });
const pr = (number: number, branch: string, state: BranchPullRequest["state"], owner = "o"): BranchPullRequest => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state,
  branch,
  head_owner: owner,
  is_cross: owner !== "o",
  merge: null,
});

test("知らせ: ブランチごとのいちばん新しい PR がマージ済み・閉じたなら知らせ、開いていれば知らせない（本体・ブランチのないもの・fork からの同じ名前の PR は見ない）", () => {
  const worktrees = [worktree("main", { main: true }), worktree("feat/a"), worktree("feat/b"), worktree("feat/c"), worktree("feat/d"), worktree(null)];
  const prs = [
    pr(1, "main", "MERGED"),
    pr(2, "feat/a", "MERGED"),
    // 閉じたあと開き直した（新しい PR が開いている）なら知らせない
    pr(3, "feat/b", "CLOSED"),
    pr(4, "feat/b", "OPEN"),
    pr(5, "feat/c", "CLOSED"),
    // fork からの同じ名前のブランチの PR は、手元のブランチのものではない
    pr(6, "feat/d", "MERGED", "someone"),
  ];
  const notices = noticesFor(7, worktrees, prs, { dismissed: new Set([5]), headOf: () => ({ fork: null }) });
  assert.deepEqual(notices, [
    { project_id: 7, worktree: "/w/feat/a", branch: "feat/a", pr: { number: 2, title: "PR 2", url: "https://github.com/o/r/pull/2", state: "MERGED" }, dismissed: false, cleaning: false },
    { project_id: 7, worktree: "/w/feat/c", branch: "feat/c", pr: { number: 5, title: "PR 5", url: "https://github.com/o/r/pull/5", state: "CLOSED" }, dismissed: true, cleaning: false },
  ]);
  // プッシュ先は、ブランチごとに違うことがある
  const mixed = noticesFor(7, worktrees, prs, { dismissed: new Set(), headOf: (branch) => ({ fork: branch === "feat/d" ? "Someone" : null }) });
  assert.deepEqual(mixed.map((n) => n.branch), ["feat/a", "feat/c", "feat/d"]);
  // プッシュ先を決められないブランチは、だれの PR か分からないので知らせない
  const unknown = noticesFor(7, worktrees, prs, { dismissed: new Set(), headOf: (branch) => (branch === "feat/a" ? undefined : { fork: null }) });
  assert.deepEqual(unknown.map((n) => n.branch), ["feat/c"]);
  assert.deepEqual(noticesFor(7, worktrees, [], { dismissed: new Set(), headOf: () => ({ fork: null }) }), []);
});

test("見張るプロジェクト: しまったものと見えないプロジェクト（共通のノート）には聞かない", async () => {
  const store = testStore();
  afterTest(() => store.close());
  store.projects.create({ name: "p", repo_path: "/repo/p", provider: "claude" });
  store.projects.update(store.projects.create({ name: "old", repo_path: "/repo/old", provider: "claude" }).id, { archived_at: "2026-01-01T00:00:00.000Z" });
  store.projects.create({ name: "共通のノート", repo_path: "/repo/common", provider: "claude", kind: "common" });
  const asked: string[] = [];
  const watch = new WorktreePrWatch({
    store,
    publish: () => {},
    clock: manualClock(),
    isGitRepo: async (repo) => {
      asked.push(repo);
      return false;
    },
    listWorktrees: async () => [],
    listPullRequests: async () => [],
  });
  await watch.checkAll();
  assert.deepEqual(asked, ["/repo/p"]);
});

/** fork（me/r）に置くブランチのあるリポジトリと、その見張り。worktrees・prs はテストが変える */
function watchingFork(prs: BranchPullRequest[], branches: string[]) {
  const store = testStore();
  afterTest(() => store.close());
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("remote", "add", "origin", "https://github.com/me/r.git");
  git("remote", "add", "upstream", "https://github.com/org/r.git");
  for (const name of branches) git("branch", name);
  const project = store.projects.create({ name: "p", repo_path: dir, provider: "claude" });
  const now = { worktrees: branches.map((b) => worktree(b)), asked: 0, answering: async () => {}, listing: async () => {} };
  const watch = new WorktreePrWatch({
    store,
    publish: () => {},
    clock: manualClock(),
    isGitRepo: async () => true,
    resolveTarget: async () => ({ host: "github.com", repo: "org/r" }),
    listWorktrees: async () => {
      const { worktrees } = now;
      await now.listing();
      return worktrees;
    },
    listPullRequests: async () => (now.asked++, await now.answering(), prs),
  });
  const shown = () => watch.list().map((n) => [n.branch, n.pr.number, n.dismissed]);
  return { store, dir, git, project, now, watch, shown };
}

test("プッシュ先: fork に置くブランチの PR を、ワークツリーを消したあとの作り直しでも同じ持ち主で見る。プッシュ先を読めなければ、前の知らせと、確認を閉じた覚えを残す", async () => {
  const { store, dir, project, now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me"), pr(2, "feat/b", "MERGED", "me"), pr(3, "feat/b", "OPEN")], ["feat/a", "feat/b"]);
  await watch.checkAll();
  watch.dismiss(project.id, 2);
  assert.deepEqual(shown(), [["feat/a", 1, false], ["feat/b", 2, true]]);
  now.worktrees = [worktree("feat/b")];
  await watch.recomputeAll();
  assert.deepEqual([shown(), now.asked], [[["feat/b", 2, true]], 1]);
  // Git が読めなくなった
  fs.renameSync(path.join(dir, ".git"), path.join(dir, "git-away"));
  await watch.checkAll();
  assert.deepEqual(shown(), [["feat/b", 2, true]]);
  assert.ok(store.prNotices.dismissed(project.id).has(2));
});

test("消したワークツリーを戻したら、GitHub に聞き直さずに知らせを出す（最後の 1 つだったときも、聞いたときになかったワークツリーも）", async () => {
  const { now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me"), pr(2, "feat/b", "MERGED", "me")], ["feat/a", "feat/b"]);
  now.worktrees = [worktree("feat/a")];
  await watch.checkAll();
  now.worktrees = [];
  await watch.recomputeAll();
  assert.deepEqual(shown(), []);
  now.worktrees = [worktree("feat/a"), worktree("feat/b")];
  await watch.recomputeAll();
  assert.deepEqual([shown(), now.asked], [[["feat/a", 1, false], ["feat/b", 2, false]], 1]);
});

test("プッシュ先を決められないブランチは、同じ名前の PR がマージ済みでも知らせない", async () => {
  const { git, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED"), pr(2, "feat/a", "MERGED", "me")], ["feat/a"]);
  git("config", "remote.origin.pushurl", "/Volumes/disk/r.git");
  await watch.checkAll();
  assert.deepEqual(shown(), []);
  git("config", "--unset", "remote.origin.pushurl");
  await watch.checkAll();
  assert.deepEqual(shown(), [["feat/a", 2, false]]);
});

test("GitHub の答えを待つ間に、見張りを切った・ブランチを切り替えたなら、いまの様子で知らせを作る", async () => {
  const { store, project, now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me"), pr(2, "feat/b", "MERGED", "me")], ["feat/a", "feat/b"]);
  now.worktrees = [worktree("feat/a")];
  now.answering = async () => void (now.worktrees = [worktree("feat/b", { path: "/w/feat/a" })]);
  await watch.checkAll();
  assert.deepEqual(shown(), [["feat/b", 2, false]]);
  now.answering = async () => void store.projects.update(project.id, { pr_watch: false });
  await watch.checkAll();
  assert.deepEqual(shown(), []);
});

test("設定を変えて聞き直したあとに、前の設定で聞いた答えが届いても使わない", async () => {
  const prs = [pr(1, "feat/a", "MERGED", "me")];
  const { project, now, watch, shown } = watchingFork(prs, ["feat/a"]);
  const late = Promise.withResolvers<void>();
  now.answering = () => late.promise;
  const first = watch.checkAll();
  while (now.asked === 0) await new Promise((done) => setImmediate(done));
  now.answering = async () => {};
  await watch.checkProject(project.id);
  assert.deepEqual(shown(), [["feat/a", 1, false]]);
  prs[0] = pr(9, "feat/a", "CLOSED", "me");
  late.resolve();
  await first;
  assert.deepEqual(shown(), [["feat/a", 1, false]]);
});

test("作り直しでは、プッシュ先もいまのものを読む。ブランチを切り替えたら知らせを作り直し、確認を閉じた覚えは残す", async () => {
  const { store, git, project, now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me")], ["feat/a", "feat/b"]);
  now.worktrees = [worktree("feat/a")];
  await watch.checkAll();
  watch.dismiss(project.id, 1);
  now.worktrees = [worktree("feat/b", { path: "/w/feat/a" })];
  await watch.branchesChanged(project.id);
  assert.deepEqual(shown(), []);
  now.worktrees = [worktree("feat/a")];
  await watch.branchesChanged(project.id);
  assert.deepEqual([shown(), now.asked, store.prNotices.dismissed(project.id).has(1)], [[["feat/a", 1, true]], 1, true]);
  git("config", "remote.origin.pushurl", "https://github.com/someone/r.git");
  await watch.recomputeAll();
  assert.deepEqual([shown(), now.asked], [[], 1]);
});

test("知らせを作っている途中でブランチを戻したら、作り直す。先に始めた作り直しがあとで終わっても、その知らせは使わない", async () => {
  const { project, now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me"), pr(2, "feat/b", "MERGED", "me")], ["feat/a", "feat/b"]);
  const on = (branch: string) => [worktree(branch, { path: "/w/x" })];
  now.worktrees = on("feat/a");
  await watch.checkAll();
  // feat/b の一覧を読んだところで止める
  const held = Promise.withResolvers<void>();
  now.listing = () => held.promise;
  now.worktrees = on("feat/b");
  const slow = watch.recomputeAll();
  now.listing = async () => {};
  now.worktrees = on("feat/a");
  await watch.branchesChanged(project.id);
  assert.deepEqual(shown(), [["feat/a", 1, false]]);
  held.resolve();
  await slow;
  assert.deepEqual(shown(), [["feat/a", 1, false]]);
});

test("リベースの間（ブランチから外れている）に見張りや作り直しが来ても、確認を閉じた覚えを残す。ワークツリーがなくなったら消す", async () => {
  const { store, project, now, watch, shown } = watchingFork([pr(1, "feat/a", "MERGED", "me"), pr(2, "feat/b", "MERGED", "me")], ["feat/a", "feat/b"]);
  const dismissed = () => [...store.prNotices.dismissed(project.id)];
  const detached = worktree(null, { path: "/w/feat/a" });
  await watch.checkAll();
  watch.dismiss(project.id, 1);
  for (const rest of [[worktree("feat/b")], []]) {
    now.worktrees = [detached, ...rest];
    await watch.checkAll();
    await watch.recomputeAll();
    assert.deepEqual([shown().length, dismissed()], [rest.length, [1]]);
  }
  now.worktrees = [worktree("feat/a")];
  await watch.checkAll();
  assert.deepEqual(shown(), [["feat/a", 1, true]]);
  now.worktrees = [];
  await watch.checkAll();
  assert.deepEqual(dismissed(), []);
});
