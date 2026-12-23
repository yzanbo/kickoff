// ワークツリーの一覧に付く、元のブランチの様子（手元の Git だけで分かるもの）
import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import type { WorktreeBaseStatus } from "@shared/worktrees/baseStatus";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";

const ref = (name: string): WorktreeBase => ({ kind: "branch", ref: `refs/${name}` });
const status = (patch: Partial<WorktreeBaseStatus>): WorktreeBaseStatus => ({ name: "base", state: "open", into: null, into_state: null, pending: 0, ...patch });

/** main と、そこから 1 コミット進んだ base。いまは main */
function setupStatus() {
  const ctx = setup({ features: ["worktrees"] });
  const { dir } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const git = gitIn(dir);
  const params = { projectId: ctx.project.id };
  const commit = (branch: string, message: string) => {
    git("checkout", "-q", branch);
    git("commit", "-q", "--allow-empty", "-m", message);
    git("checkout", "-q", "main");
  };
  git("branch", "base");
  commit("base", "base 1");
  const list = async () => {
    // ふだんは HEAD の見張りが、一覧の覚えを捨ててから取り直させる
    forgetWorktrees(ctx.project.repo_path);
    return (await ctx.api("GET /api/projects/:projectId/git/worktrees", { params })).body;
  };
  return {
    dir,
    git,
    commit,
    list,
    create: async (branch: string, base?: WorktreeBase) => (await ctx.api("POST /api/projects/:projectId/git/worktrees", { params, body: { branch, base } })).body,
    /** そのブランチのワークツリーの、元の様子 */
    statusOf: async (branch: string) => (await list()).find((w) => w.branch === branch)?.base,
  };
}

test("元が進んだ分を数え、既定のブランチに入ったらマージ済みとして、既定のブランチの分を数える", async () => {
  const { git, commit, create, statusOf } = setupStatus();
  const made = (await create("feat/x", ref("heads/base"))).find((w) => w.branch === "feat/x")!;
  assert.deepEqual(made.base, status({}), "作った答えにも付く");
  commit("base", "base 2");
  commit("base", "base 3");
  assert.deepEqual(await statusOf("feat/x"), status({ pending: 2 }));
  git("merge", "-q", "--no-ff", "-m", "merge", "base");
  assert.deepEqual(await statusOf("feat/x"), status({ state: "merged", into: "main", into_state: "ready", pending: 3 }));
  gitIn(made.path)("merge", "-q", "main");
  assert.deepEqual(await statusOf("feat/x"), status({ state: "merged", into: "main", into_state: "ready" }));
  commit("base", "base 4");
  assert.deepEqual(await statusOf("feat/x"), status({ pending: 1 }), "マージのあとに元が進んだら、元の分に戻す");
});

test("Git で管理していないプロジェクトの一覧では、元の記録を読もうとしない（読めないという警告を残さない）", async () => {
  const { api, project } = setup({ features: ["worktrees"] });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  assert.deepEqual((await api("GET /api/projects/:projectId/git/worktrees", { params: { projectId: project.id } })).body, []);
  assert.deepEqual(warn.mock.calls, []);
});

test("元が既定のブランチならマージ済みと言わず、自分のコミットがまだない元も言わない", async () => {
  const { git, commit, create, statusOf } = setupStatus();
  git("branch", "fresh");
  await create("feat/main", ref("heads/main"));
  await create("feat/fresh", ref("heads/fresh"));
  commit("main", "main 1");
  assert.deepEqual(await statusOf("feat/main"), status({ name: "main", pending: 1 }));
  assert.deepEqual(await statusOf("feat/fresh"), status({ name: "fresh" }));
});

test("本体が既定でないブランチにいても、そこへ入っただけではマージ済みと言わない（元が既定のブランチのときも）", async () => {
  const { git, create, statusOf } = setupStatus();
  await create("feat/x", ref("heads/base"));
  await create("feat/main", ref("heads/main"));
  git("checkout", "-q", "-b", "develop");
  git("merge", "-q", "--no-ff", "-m", "merge", "base");
  assert.deepEqual(await statusOf("feat/x"), status({}));
  assert.deepEqual(await statusOf("feat/main"), status({ name: "main" }));
});

test("元のブランチが消えていれば「もうない」にする", async () => {
  const { git, create, statusOf } = setupStatus();
  await create("feat/x", ref("heads/base"));
  git("branch", "-D", "base");
  assert.deepEqual(await statusOf("feat/x"), status({ state: "gone", pending: null }));
});

test("本体・コミットから作ったもの・ブランチから外れたものには付けない", async () => {
  const { git, list, create } = setupStatus();
  await create("feat/x", ref("heads/base"));
  await create("feat/sha", { kind: "commit", sha: git("rev-parse", "base").trim() });
  const made = (await list()).find((w) => w.branch === "feat/x")!;
  gitIn(made.path)("checkout", "-q", "--detach");
  assert.deepEqual((await list()).map((w) => w.base), [undefined, undefined, undefined]);
});

test("手元とリモートの同じブランチを合わせて数え、ほかの人の PR を取り出した手元のブランチは、同じ名前の別のブランチと取り違えない", async () => {
  const { dir, git, commit, create, statusOf } = setupStatus();
  git("remote", "add", "origin", bareRemote(dir));
  git("fetch", "-q", "origin");
  git("remote", "set-head", "origin", "main");
  await create("feat/x", ref("heads/base"));
  await create("feat/remote", ref("remotes/origin/base"));
  commit("base", "base 2");
  git("push", "-q", "origin", "base");
  git("branch", "-f", "base", "base~1");
  assert.deepEqual(await statusOf("feat/x"), status({ pending: 1 }), "手元が古くても、リモートの分を数える");
  assert.deepEqual(await statusOf("feat/remote"), status({ name: "origin/base", pending: 1 }));
  git("config", "branch.base.remote", "https://example.com/other/repo.git");
  git("config", "branch.base.merge", "refs/heads/base");
  assert.deepEqual(await statusOf("feat/x"), status({}));
  git("push", "-q", "origin", "base:main", "--force");
  git("branch", "-D", "base");
  assert.deepEqual(await statusOf("feat/x"), status({ pending: 1 }), "手元を消したら、origin の同じ名前のものを見る");
});

test("手元の main が古くても、origin/main にだけ入っていれば「マージ済み」とし、origin/main の分を数える", async () => {
  const { dir, git, create, statusOf } = setupStatus();
  git("remote", "add", "origin", bareRemote(dir));
  git("fetch", "-q", "origin");
  git("remote", "set-head", "origin", "main");
  await create("feat/x", ref("heads/base"));
  git("merge", "-q", "--no-ff", "-m", "merge", "base");
  git("push", "-q", "origin", "main");
  git("reset", "-q", "--hard", "HEAD~1");
  assert.deepEqual(await statusOf("feat/x"), status({ state: "merged", into: "main", into_state: "ready", pending: 1 }));
});

test("ワークツリーの中で別のブランチに切り替えたら、前のブランチの元は出さない。戻せば、また出す", async () => {
  const { create, list, statusOf } = setupStatus();
  const made = (await create("feat/x", ref("heads/base"))).find((w) => w.branch === "feat/x")!;
  const inWt = gitIn(made.path);
  inWt("checkout", "-q", "-b", "other");
  const switched = (await list()).find((w) => w.path === made.path);
  assert.deepEqual([switched?.branch, switched?.base], ["other", undefined]);
  inWt("checkout", "-q", "feat/x");
  assert.deepEqual(await statusOf("feat/x"), status({}));
});
