// API のテスト: 作業場所のブランチの PR（GET・POST …/git/pr）。gh は PATH に置いた偽物（testing/fakeGh.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { PUSH_TARGET_REQUIRED } from "@shared/git/pushTarget";
import type { PullRequestInfo } from "@shared/git/types";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { fakeGh } from "@/features/github/core/testing/fakeGh";

const PR = { number: 7, url: "https://github.com/o/r/pull/7", title: "直す", state: "OPEN", isDraft: false };

/** 偽の gh（PR の中身・本文を返す） */
const ghWithPr = () => fakeGh([
  ['"pr view 7 "*"--json body"', '{"body":"本文"}'],
  ['"pr view "*', JSON.stringify(PR)],
]);

/** GitHub の remote（取ってくる側）と、プッシュ先の手元の裸のリポジトリを持つプロジェクト */
function prSetup() {
  const ctx = setup({ features: ["github"] });
  const { dir, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const bare = bareRemote();
  git("remote", "add", "origin", "https://github.com/o/r.git");
  git("config", "remote.origin.pushurl", bare);
  return { ...ctx, dir, git, bare, base: `/api/projects/${ctx.project.id}/git/pr` };
}

test("ブランチの PR: origin がなければ null、あれば gh pr view の答え（連携先を --repo で渡す）", async () => {
  const calls = ghWithPr();
  const { api, project, git } = prSetup();
  git("remote", "remove", "origin");
  assert.equal((await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } })).body, null);
  git("remote", "add", "origin", "https://github.com/o/r.git");
  const res = await api("GET /api/projects/:projectId/git/pr", { params: { projectId: project.id } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { number: 7, url: PR.url, title: "直す", state: "OPEN", is_draft: false } satisfies PullRequestInfo);
  assert.deepEqual(calls(), ["pr view main --repo o/r --json number,url,title,state,isDraft"]);
});

test("ブランチの PR: リモートが 2 つ以上で origin がなくても、同じ名前を追いかけていれば、そのリモートの持ち主のブランチとして読む・作る。名前がずれていれば作らない", async () => {
  const calls = ghWithPr();
  const { api, call, base, project, git, bare } = prSetup();
  git("remote", "rename", "origin", "hub");
  git("remote", "add", "fork", "https://github.com/me/r.git");
  git("config", "remote.fork.pushurl", bare);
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
  const view = "pr view me:feat --repo o/r --json number,url,title,state,isDraft";
  assert.deepEqual(calls(), [view, "pr create --repo o/r --fill --head me:feat", view]);
});

test("PR を作る: branch を渡すとそのブランチをプッシュしてから gh pr create、結び付いた issue があれば Closes を足す", async () => {
  const calls = ghWithPr();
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
    "pr view feature/x --repo o/r --json number,url,title,state,isDraft",
    "pr view 7 --repo o/r --json body",
    "pr edit 7 --repo o/r --body 本文\n\nCloses #12",
  ].flatMap((l) => l.split("\n")));

  // ブランチ名が「-」で始まるものは 400（gh を呼ばない）
  assert.equal((await call("POST", base, { branch: "" })).status, 400);
});

test("PR を作る: 追いかけ先の名前がずれていたら、同じ名前のブランチと比べ、足りないときだけ送り先を求める", async () => {
  const calls = ghWithPr();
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
  ghWithPr();
  const { call, base, bare, dir, git } = prSetup();
  git("switch", "-q", "-c", "feat");
  git("push", "-q", "-u", "origin", "feat");
  gitIn(bare)("branch", "-D", "feat");
  git("update-ref", "-d", "refs/remotes/origin/feat");
  commitFile(dir, "b.txt", "b\n", "b");
  assert.equal((await call("POST", base, {})).status, 201);
  assert.equal(gitIn(bare)("rev-parse", "refs/heads/feat").trim(), git("rev-parse", "HEAD").trim());
});
