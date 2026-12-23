// API のテスト: 作業場所のブランチの PR（GET・POST …/git/pr）。gh は PATH に置いた偽物（testing/fakeGh.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { PUSH_TARGET_REQUIRED } from "@shared/git/pushTarget";
import type { PullRequestInfo } from "@shared/git/types";
import { setup } from "@/app/core/testing/testServer";
import { commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { fakeGh } from "@/features/github/core/testing/fakeGh";
import { fakeGitHubSsh, githubSshUrl } from "@/features/github/core/testing/fakeGitHubSsh";

const PR = { number: 7, url: "https://github.com/o/r/pull/7", title: "直す", state: "OPEN", isDraft: false };

/** 偽の gh の一覧の 1 件（branch から出した PR。fork = fork の持ち主） */
const rowOf = (branch: string, over: { fork?: string; number?: number; state?: string } = {}) => ({
  ...PR,
  number: over.number ?? PR.number,
  state: over.state ?? PR.state,
  headRefName: branch,
  headRepositoryOwner: { login: over.fork ?? "o" },
  isCrossRepository: over.fork !== undefined,
});

/** 偽の gh（PR の一覧・本文を返す） */
const ghWithPr = (...rows: ReturnType<typeof rowOf>[]) => fakeGh([
  ['"pr view 7 "*"--json body"', '{"body":"本文"}'],
  ['"pr list "*', JSON.stringify(rows)],
]);

/** PR を探すときの gh の呼び出し */
const listCall = (branch: string, repo = " --repo o/r") => `pr list${repo} --state all --head ${branch} --limit 100 --json number,url,title,state,isDraft,headRefName,headRepositoryOwner,isCrossRepository`;

/** GitHub の remote（つなぐ先は手元の裸のリポジトリ）を持つプロジェクト */
function prSetup() {
  const ctx = setup({ features: ["github"] });
  const { dir, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const dirOf = fakeGitHubSsh(git, ["o/r", "me/r"]);
  git("remote", "add", "origin", githubSshUrl("o/r"));
  return { ...ctx, dir, git, bare: dirOf("o/r"), fork: dirOf("me/r"), base: `/api/projects/${ctx.project.id}/git/pr` };
}

test("ブランチの PR: origin がなければ null、あれば gh pr list の答え（連携先を --repo で渡す）", async () => {
  const calls = ghWithPr(rowOf("main"));
  const { api, project, git } = prSetup();
  git("remote", "remove", "origin");
  assert.equal((await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body, null);
  git("remote", "add", "origin", githubSshUrl("o/r"));
  const res = await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { number: 7, url: PR.url, title: "直す", state: "OPEN", is_draft: false } satisfies PullRequestInfo);
  assert.deepEqual(calls(), [listCall("main")]);
});

test("ブランチの PR: リモートが 2 つ以上で origin がなくても、同じ名前を追いかけていれば、そのリモートの持ち主のブランチとして読む・作る。名前がずれていれば作らない", async () => {
  const calls = ghWithPr(rowOf("feat", { number: 9 }), rowOf("feat", { number: 8, fork: "you" }), rowOf("feat", { fork: "Me" }));
  const { api, call, base, project, git } = prSetup();
  git("remote", "rename", "origin", "hub");
  git("remote", "add", "fork", githubSshUrl("me/r"));
  await api("PATCH /api/projects/:projectId", { params: { projectId: project.id }, body: { github_remote: "hub" } });
  const pr = async () => (await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body;
  git("switch", "-q", "-c", "feat");
  assert.equal(await pr(), null);
  git("push", "-q", "-u", "fork", "feat:develop");
  assert.equal(await pr(), null);
  assert.equal((await call("POST", base, {})).status, 400);
  assert.deepEqual(calls(), []);
  git("push", "-q", "-u", "fork", "feat");
  assert.equal((await pr())?.number, 7);
  assert.equal((await call("POST", base, {})).status, 201);
  assert.deepEqual(calls(), [listCall("feat"), "pr create --repo o/r --fill --head me:feat", listCall("feat")]);
});

test("PR を作る: 持ち主はプッシュのあとに決める（追いかけ先が fork から消えていれば、送った origin の持ち主）。プッシュ先を決められなければ、読むのは null、作るのは断る", async () => {
  const calls = ghWithPr(rowOf("feat"));
  const { api, call, base, project, git, fork } = prSetup();
  git("remote", "add", "fork", githubSshUrl("me/r"));
  git("switch", "-q", "-c", "feat");
  git("push", "-q", "-u", "fork", "feat");
  gitIn(fork)("branch", "-D", "feat");
  git("update-ref", "-d", "refs/remotes/fork/feat");
  assert.equal((await call("POST", base, {})).status, 201);
  assert.equal(calls()[0], "pr create --repo o/r --fill --head feat");
  const before = calls().length;
  // 1 つのリモートに、持ち主の違うプッシュ先が 2 つある
  git("config", "--add", "remote.origin.pushurl", githubSshUrl("o/r"));
  git("config", "--add", "remote.origin.pushurl", githubSshUrl("me/r"));
  assert.equal((await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body, null);
  const refused = await call("POST", base, {});
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /「feat」のプッシュ先が、どの GitHub のリポジトリか決められない/);
  assert.equal(calls().length, before);
});

test("PR を作る: branch を渡すとそのブランチをプッシュしてから gh pr create、結び付いた issue があれば Closes を足す", async () => {
  const calls = ghWithPr(rowOf("feature/x"));
  const { call, base, store, project, bare, git } = prSetup();
  git("switch", "-q", "-c", "feature/x");
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "issue のチャット", status: "completed", model: null });
  store.chats.setGitHub(chat.id, { kind: "issue", number: 12, repo: "o/r" });

  const res = await call("POST", base, { branch: "feature/x" });
  assert.equal(res.status, 201);
  assert.equal((res.body as PullRequestInfo).number, 7);
  // プッシュ先にブランチが届き、追いかけるようになった
  assert.match(gitIn(bare)("branch", "--list", "feature/x"), /feature\/x/);
  assert.deepEqual(calls(), [
    "pr create --repo o/r --fill --head feature/x",
    listCall("feature/x"),
    "pr view 7 --repo o/r --json body",
    "pr edit 7 --repo o/r --body 本文\n\nCloses #12",
  ].flatMap((l) => l.split("\n")));

  // ブランチ名が「-」で始まるものは 400（gh を呼ばない）
  assert.equal((await call("POST", base, { branch: "" })).status, 400);
});

test("PR を作る: 追いかけ先の名前がずれていたら、同じ名前のブランチと比べ、足りないときだけ送り先を求める", async () => {
  const calls = ghWithPr(rowOf("feat"));
  const { call, base, bare, dir, git } = prSetup();
  const remoteTip = (branch: string) => gitIn(bare)("for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`).trim();
  git("branch", "develop");
  git("push", "-q", "origin", "develop");
  // origin/develop と差のない feat（追いかけ先との差では、feat が GitHub にないことに気づけない）
  git("update-ref", "refs/remotes/origin/develop", "develop");
  git("switch", "-q", "-c", "feat", "--track", "origin/develop");
  const develop = remoteTip("develop");
  const seen = { seen_upstream: "origin/develop" };

  for (const body of [{}, { branch: "feat" }, { destination: { to: "upstream", ...seen } }]) {
    const refused = await call("POST", base, body);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.code, PUSH_TARGET_REQUIRED);
  }
  assert.deepEqual(calls(), []);
  assert.equal((await call("POST", base, { destination: { to: "same_name", ...seen } })).status, 201);
  assert.equal(remoteTip("feat"), git("rev-parse", "HEAD").trim());

  // 名前がずれたままでも、同じ名前のブランチが最新なら聞かずに作る。手元が進めば求める
  git("update-ref", "refs/remotes/origin/develop", "develop");
  git("branch", "-q", "--set-upstream-to=origin/develop");
  assert.equal((await call("POST", base, {})).status, 201);
  commitFile(dir, "b.txt", "b\n", "b");
  assert.equal((await call("POST", base, {})).status, 409);
  assert.equal(remoteTip("develop"), develop);
});

test("PR を作る: 追いかけ先がリモートから消えていれば、必ず先にプッシュする", async () => {
  ghWithPr(rowOf("feat"));
  const { call, base, bare, dir, git } = prSetup();
  git("switch", "-q", "-c", "feat");
  git("push", "-q", "-u", "origin", "feat");
  gitIn(bare)("branch", "-D", "feat");
  git("update-ref", "-d", "refs/remotes/origin/feat");
  commitFile(dir, "b.txt", "b\n", "b");
  assert.equal((await call("POST", base, {})).status, 201);
  assert.equal(gitIn(bare)("rev-parse", "refs/heads/feat").trim(), git("rev-parse", "HEAD").trim());
});

test("ブランチの PR: 開いているものを先に、なければいちばん新しいもの。番号と同じ名前のブランチでも、その番号の PR と取り違えない", async () => {
  const { api, project, git } = prSetup();
  const pr = async () => (await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body?.number ?? null;
  git("switch", "-q", "-c", "42");
  const calls = ghWithPr(rowOf("42", { number: 5, state: "CLOSED" }), rowOf("42", { number: 3 }), rowOf("other", { number: 42 }));
  assert.equal(await pr(), 3);
  assert.deepEqual(calls(), [listCall("42")]);
  ghWithPr(rowOf("42", { number: 5, state: "CLOSED" }), rowOf("42", { number: 6, state: "MERGED" }));
  assert.equal(await pr(), 6);
});

test("ブランチの PR: gh pr checkout で取り出したほかの人の PR のブランチを、origin の同じ名前のブランチとみなさない。プッシュして作れば、origin のものになる", async () => {
  const calls = ghWithPr(rowOf("feat"));
  const { api, call, base, project, git } = prSetup();
  const pr = async () => (await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body?.number ?? null;
  git("switch", "-q", "-c", "feat");
  assert.equal(await pr(), 7);
  const before = calls().length;
  for (const [remote, ref] of [["https://github.com/you/r.git", "refs/heads/feat"], ["origin", "refs/pull/9/head"]]) {
    git("config", "branch.feat.remote", remote);
    git("config", "branch.feat.merge", ref);
    assert.equal(await pr(), null);
    const status = (await api("GET /api/projects/:projectId/git/status", { params: { projectId: project.id } })).body;
    assert.deepEqual(status.repo && [status.upstream, status.head_remote, status.publish_remote], [null, null, "origin"]);
  }
  assert.equal(calls().length, before);
  assert.equal((await call("POST", base, {})).status, 201);
  assert.equal(await pr(), 7);
});

test("ブランチの PR: リモートが全部 SSH の別名で連携先を読めないとき、1 つだけならそのリポジトリの PR、2 つ以上ならプッシュ先の持ち主の PR だけ", async () => {
  const calls = ghWithPr(rowOf("feat", { number: 9 }), rowOf("feat", { fork: "me" }));
  const { api, project, git } = prSetup();
  const pr = async () => (await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body?.number ?? null;
  git("switch", "-q", "-c", "feat");
  git("remote", "set-url", "origin", "gh-work:Me/r.git");
  assert.equal(await pr(), 9);
  git("remote", "add", "upstream", "git@gh-work:o/r.git");
  assert.equal(await pr(), 7);
  assert.deepEqual(calls(), [listCall("feat", ""), listCall("feat", "")]);
  // 別名でもないプッシュ先の持ち主は、GitHub のものか分からない
  git("config", "remote.origin.pushurl", "git@gitlab.com:me/r.git");
  assert.equal(await pr(), null);
});
