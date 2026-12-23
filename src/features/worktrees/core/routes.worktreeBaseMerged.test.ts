// 元のブランチの PR がマージされたとき、ワークツリーの一覧に付く様子（PR の一覧は偽物・Git は本物）
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import type { WorktreeBaseStatus } from "@shared/worktrees/baseStatus";
import { setup } from "@/app/core/testing/testServer";
import { testFakes, type TestFakes } from "@/app/core/testing/testEnv";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";

const status = (patch: Partial<WorktreeBaseStatus>): WorktreeBaseStatus => ({ name: "base", state: "open", into: null, into_state: null, pending: 0, ...patch });
const mergedTo = (into: string, patch: Partial<WorktreeBaseStatus> = {}) => status({ state: "merged", into, into_state: "ready", ...patch });

/** main と、そこから 1 コミット進んだ base と、base から作った feat/x のワークツリー（GitHub の o/r に置く） */
async function setupMerged(opts: { fakes?: TestFakes; dbFile?: string } = {}) {
  const ctx = setup({ features: ["worktrees", "github"], ...opts });
  const { dir } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const git = gitIn(dir);
  git("remote", "add", "origin", "https://github.com/o/r.git");
  const params = { projectId: ctx.project.id };
  const sha = (ref: string) => git("rev-parse", ref).trim();
  /** ブランチに 1 つ足して、その番号を返す（いまは main のまま） */
  const commit = (branch: string, message: string) => {
    git("checkout", "-q", branch);
    git("commit", "-q", "--allow-empty", "-m", message);
    git("checkout", "-q", "main");
    return sha(branch);
  };
  git("branch", "base");
  commit("base", "base 1");
  await ctx.api("POST /api/projects/:projectId/git/worktrees", { params, body: { branch: "feat/x", base: { kind: "branch", ref: "refs/heads/base" } } });
  return {
    ctx,
    git,
    sha,
    commit,
    /** 見張りが、base の PR がマージされたのを見つけた */
    found: async (merge: { into: string; head_sha: string; merge_commit: string | null; merged_at?: string }, number = 1) => {
      const pull = { number, title: "", url: "", state: "MERGED" as const, branch: "base", head_owner: "o", is_cross: false };
      ctx.prFake.prs = [{ ...pull, merge: { merged_at: "2999-01-01T00:00:00Z", ...merge } }];
      await ctx.prWatch.checkAll();
    },
    forgetPulls: () => void (ctx.prFake.prs = []),
    checkAll: () => ctx.prWatch.checkAll(),
    base: async () => {
      forgetWorktrees(ctx.project.repo_path);
      return (await ctx.api("GET /api/projects/:projectId/git/worktrees", { params })).body.find((w) => w.branch === "feat/x")?.base;
    },
  };
}

test("スカッシュでマージされ、元のブランチが消えても「マージ済み」。PR が一覧から外れても覚えている", async () => {
  const t = await setupMerged();
  const head_sha = t.sha("base");
  const merge_commit = t.commit("main", "squash");
  await t.found({ into: "main", head_sha, merge_commit });
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
  t.git("branch", "-D", "base");
  t.forgetPulls();
  await t.checkAll();
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
});

test("マージのあとに元が進んだら、元の分の数に戻す", async () => {
  const t = await setupMerged();
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit: t.commit("main", "squash") });
  t.commit("base", "base 2");
  assert.deepEqual(await t.base(), status({ pending: 1 }));
});

test("送り先が手元で古ければ「最新でない」、手元になければ「ない」、既定のブランチにも入れば既定のブランチを相手にする", async () => {
  const t = await setupMerged();
  t.git("branch", "develop");
  await t.found({ into: "develop", head_sha: t.sha("base"), merge_commit: "c".repeat(40) });
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "behind", pending: null }));
  const merge_commit = t.commit("develop", "squash");
  await t.found({ into: "develop", head_sha: t.sha("base"), merge_commit, merged_at: "2999-01-02T00:00:00Z" }, 2);
  assert.deepEqual(await t.base(), mergedTo("develop", { pending: 1 }));
  t.git("branch", "-m", "develop", "elsewhere");
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "missing", pending: null }));
  t.git("merge", "-q", "--ff-only", "elsewhere");
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
});

test("origin とは別の名前のリモートが PR の連携先なら、そこのマージ先も見る。連携先でないリモートは見ない", async () => {
  const t = await setupMerged();
  t.git("remote", "add", "company", "https://github.com/company/r.git");
  const merge_commit = t.commit("main", "squash");
  t.git("update-ref", "refs/remotes/company/main", merge_commit);
  t.git("reset", "-q", "--hard", "HEAD~1");
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit });
  assert.deepEqual(await t.base(), mergedTo("main", { into_state: "behind", pending: null }));
  t.git("config", "remote.company.gh-resolved", "base");
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
});

test("origin・upstream が GitHub でなければ、ほかの GitHub のリモートに取ってきたマージ先も見る", async () => {
  const t = await setupMerged();
  const merge_commit = t.commit("main", "squash");
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit });
  t.git("reset", "-q", "--hard", "HEAD~1");
  t.git("remote", "set-url", "origin", "https://gitlab.com/o/r.git");
  t.git("remote", "add", "company", "https://github.com/o/r.git");
  assert.deepEqual(await t.base(), mergedTo("main", { into_state: "behind", pending: null }));
  t.git("update-ref", "refs/remotes/company/main", merge_commit);
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
});

test("同じ PR でも、フェッチする前は「最新でない」、したあとは数を出す（手元の main が古くても、origin/main にあれば数える）", async () => {
  const t = await setupMerged();
  const merge_commit = t.commit("main", "squash");
  t.git("reset", "-q", "--hard", "HEAD~1");
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit });
  assert.deepEqual(await t.base(), mergedTo("main", { into_state: "behind", pending: null }));
  t.git("update-ref", "refs/remotes/origin/main", merge_commit);
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 1 }));
});

test("見つけたマージは、GitHub につながらなくなっても・見張りを切っても・起動し直しても覚えている", async () => {
  const fakes = testFakes(tempDir());
  const dbFile = path.join(tempDir(), "kickoff.db");
  const t = await setupMerged({ fakes, dbFile });
  const { project } = t.ctx;
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit: t.commit("main", "squash") });
  const merged = mergedTo("main", { pending: 1 });
  fakes.prFake.fail = true;
  await t.checkAll();
  assert.deepEqual(await t.base(), merged);
  fakes.prFake.fail = false;
  t.forgetPulls();
  await t.ctx.api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { pr_watch: false } });
  await t.checkAll();
  assert.deepEqual(await t.base(), merged);
  const next = setup({ features: ["worktrees", "github"], fakes, dbFile });
  forgetWorktrees(project.repo_path);
  const list = (await next.api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: project.id } })).body;
  assert.deepEqual(list.find((w) => w.branch === "feat/x")?.base, merged);
});

test("元のコミットも、いまの先も入っていない PR（同じ名前を使い回した別の PR）と、作る前にマージされた PR は使わない", async () => {
  const t = await setupMerged();
  const head_sha = t.commit("main", "別の作業");
  await t.found({ into: "main", head_sha, merge_commit: head_sha });
  assert.deepEqual(await t.base(), status({}));
  await t.found({ into: "main", head_sha: t.sha("base"), merge_commit: head_sha, merged_at: "2000-01-01T00:00:00Z" });
  assert.deepEqual(await t.base(), status({}));
});

test("元のブランチをリベースしてからマージしても、残っているうちに確かめていれば「マージ済み」", async () => {
  const t = await setupMerged();
  t.commit("main", "main 1");
  t.git("branch", "-f", "base", "main");
  const head_sha = t.commit("base", "リベースした base 1");
  await t.found({ into: "main", head_sha, merge_commit: t.commit("main", "squash") });
  t.git("branch", "-D", "base");
  assert.deepEqual(await t.base(), mergedTo("main", { pending: 2 }));
});

test("マージ先がリモートから消え、手元に古いものだけが残っていれば、「取ってきていません」でなく「もうない」", async () => {
  const t = await setupMerged();
  t.git("branch", "develop");
  await t.found({ into: "develop", head_sha: t.sha("base"), merge_commit: "c".repeat(40) });
  t.git("update-ref", "refs/remotes/origin/develop", "main");
  t.git("update-ref", "refs/remotes/origin/main", "main");
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "behind", pending: null }));
  t.git("update-ref", "-d", "refs/remotes/origin/develop");
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "removed", pending: null }));
  // 初めから取ってこない設定か、まだ取ってきていないリモートがあれば、消えたとは言わない
  t.git("config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main");
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "behind", pending: null }));
  t.git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  t.git("remote", "add", "upstream", "https://github.com/up/r.git");
  assert.deepEqual(await t.base(), mergedTo("develop", { into_state: "behind", pending: null }));
});
