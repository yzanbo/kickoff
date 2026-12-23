// 元のブランチのマージ済みの PR を選んで渡す・PR の最後のコミットを取り寄せる（リモートは手元の bare のリポジトリ）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BasePull } from "@/features/worktrees/core/index";
import { bareRemote, gitRepo } from "@/foundation/core/testing/gitRepo";
import { git as gitOf } from "@/foundation/core/workplace/git";
import { BasePulls } from "./basePulls";
import { hasCommit } from "./pullHead";
import type { BranchPullRequest } from "./pulls";

const TARGET = { host: "github.com", repo: "o/r" };
const SINCE = "2030-01-01T00:00:00.500Z";
const AFTER = "2030-01-01T00:00:01Z";

const pr = (number: number, branch: string, merge: Partial<NonNullable<BranchPullRequest["merge"]>> | null, owner = "o"): BranchPullRequest => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: merge ? "MERGED" : "CLOSED",
  branch,
  head_owner: owner,
  is_cross: owner !== "o",
  merge: merge && { into: "main", head_sha: "a".repeat(40), merge_commit: null, merged_at: AFTER, ...merge },
});

/** o/r に置くリポジトリ。url は PR のコミットを取り寄せる先（bare） */
function setupPulls(watched: { branch: string; remote?: string | null }[]) {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("remote", "add", "origin", "https://github.com/o/r.git");
  const bare = bareRemote(dir);
  git("commit", "-q", "--allow-empty", "-m", "PR の最後のコミット");
  const head = git("rev-parse", "HEAD").trim();
  git("push", "-q", bare, "HEAD:refs/pull/7/head");
  git("reset", "-q", "--hard", "HEAD~1");
  git("reflog", "expire", "--expire=now", "--all");
  git("gc", "-q", "--prune=now");
  const given: BasePull[][] = [];
  const seen = { fetches: 0 };
  const pulls = new BasePulls({
    bases: {
      watched: async () => watched.map(({ branch, remote = null }) => ({ ref: remote ? `refs/remotes/${remote}/${branch}` : `refs/heads/${branch}`, branch, remote, since: SINCE })),
      merged: async (_projectId, found) => void given.push([...found]),
    },
    remoteGit: (cwd) => (seen.fetches++, gitOf(cwd)),
    withRepoLock: (_dir, _kind, run) => run(),
    remotes: async () => [{ name: "origin", ...TARGET, url: bare }],
  });
  return { dir, git, head, given, seen, follow: (prs: BranchPullRequest[]) => pulls.follow({ id: 1, repo_path: dir }, TARGET, prs) };
}

test("名前と持ち主が合い、ワークツリーを作ったあとにマージされた PR だけを渡す（元にリモートのブランチを選んだときも）", async () => {
  const { git, given, follow } = setupPulls([{ branch: "base" }, { branch: "far", remote: "origin" }]);
  const head_sha = git("rev-parse", "HEAD").trim();
  await follow([
    pr(1, "base", { head_sha }),
    pr(2, "far", { head_sha, into: "develop" }),
    pr(3, "base", null),
    pr(4, "other", { head_sha }),
    pr(5, "base", { head_sha }, "someone"),
    pr(6, "base", { head_sha, merged_at: "2030-01-01T00:00:00Z" }),
  ]);
  assert.deepEqual(given, [
    [
      { ref: "refs/heads/base", number: 1, into: "main", head_sha, merge_commit: null, merged_at: AFTER },
      { ref: "refs/remotes/origin/far", number: 2, into: "develop", head_sha, merge_commit: null, merged_at: AFTER },
    ],
  ]);
});

test("手元とリモートの 2 つの元が同じ PR を指していても、取り寄せるのは 1 回", async () => {
  const { head, given, seen, follow } = setupPulls([{ branch: "base" }, { branch: "base", remote: "origin" }]);
  await follow([pr(7, "base", { head_sha: head })]);
  assert.deepEqual([given[0]?.length, seen.fetches], [2, 1]);
});

test("渡すものがなければ、何も渡さず、取り寄せもしない", async () => {
  const { given, seen, follow } = setupPulls([{ branch: "base" }]);
  await follow([]);
  await follow([pr(1, "other", {}), pr(2, "base", null)]);
  assert.deepEqual([given, seen.fetches], [[], 0]);
});

test("PR の最後のコミットが手元になければ取り寄せる。参照は残さず、取れなければ 3 回でやめる", async () => {
  const { dir, git, head, given, seen, follow } = setupPulls([{ branch: "base" }]);
  assert.equal(await hasCommit(dir, head), false);
  const refs = git("for-each-ref");
  await follow([pr(7, "base", { head_sha: head })]);
  await follow([pr(7, "base", { head_sha: head })]);
  assert.deepEqual([await hasCommit(dir, head), seen.fetches, given.length, git("for-each-ref")], [true, 1, 2, refs]);
  for (let i = 0; i < 5; i++) await follow([pr(8, "base", { head_sha: "b".repeat(40) })]);
  assert.equal(seen.fetches, 4);
});
