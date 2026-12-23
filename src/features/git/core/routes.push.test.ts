// API のテスト: プッシュの送り先（追いかけ先の名前がずれたブランチを、黙って別のブランチへ送らない）
import assert from "node:assert/strict";
import { test } from "vitest";
import { NO_PUBLISH_REMOTE, PUSH_TARGET_REQUIRED, type PushDestination } from "@shared/git/pushTarget";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { bareRemote, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { git as plainGit } from "@/foundation/core/workplace/git";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { publishBranch } from "./push";

/** main と develop をリモート（既定は origin）にプッシュしたプロジェクト */
function pushSetup(remote = "origin") {
  const { api, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const bare = bareRemote();
  git("remote", "add", remote, bare);
  git("branch", "develop");
  git("push", "-q", "-u", remote, "main", "develop");
  const params = { projectId: project.id };
  return {
    dir,
    git,
    push: (destination?: PushDestination) => api("POST /api/projects/:projectId/git/push", { params, body: { destination } }),
    act: (body: { action: "push"; branch: string; destination?: PushDestination } | { action: "create_branch"; name: string; from: string; checkout: boolean }) => api("POST /api/projects/:projectId/git/branch-action", { params, body }),
    status: async () => (await api("GET /api/projects/:projectId/git/status", { params })).body,
    target: async (branch?: string) => (await api("GET /api/projects/:projectId/git/push-target", { params, query: { branch } })).body,
    /** origin のそのブランチの先（なければ空） */
    remoteTip: (branch: string) => gitIn(bare)("for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`).trim(),
    removeRemote: (branch: string) => {
      gitIn(bare)("branch", "-D", branch);
      git("fetch", "-q", "--prune", remote);
    },
    commit: (name: string) => commitFile(dir, `${name}.txt`, "x\n", name),
    head: () => git("rev-parse", "HEAD").trim(),
  };
}

test("新しいブランチ: リモートのブランチから作っても追いかけず、はじめのプッシュは同じ名前のブランチに入る", async () => {
  const { act, target, push, status, commit, head, remoteTip } = pushSetup();
  const develop = remoteTip("develop");
  await act({ action: "create_branch", name: "later", from: "origin/develop", checkout: false });
  assert.deepEqual((await target("later")).target, { kind: "first" });
  await act({ action: "create_branch", name: "feat", from: "origin/develop", checkout: true });
  assert.deepEqual(await target(), { branch: "feat", target: { kind: "first" }, several_remotes: false, publish_remote: "origin" });
  commit("feat");
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("feat"), head());
  assert.equal(remoteTip("develop"), develop);
  const st = await status();
  assert.equal(st.repo && st.upstream, "origin/feat");
});

test("名前のずれたプッシュ: 送り先の指定がない・見ていた追いかけ先が違うと断り、同じ名前を選ぶと追いかけ先も直る", async () => {
  const { git, push, act, target, commit, head, remoteTip } = pushSetup();
  const develop = remoteTip("develop");
  git("switch", "-q", "-c", "feat", "--track", "origin/develop");
  commit("feat");
  assert.deepEqual((await target()).target, { kind: "crossed", upstream: "origin/develop", upstream_branch: "develop" });

  for (const res of [
    await push(),
    await push({ to: "same_name", seen_upstream: "origin/main" }),
    await push({ to: "upstream", seen_upstream: "origin/main" }),
    await act({ action: "push", branch: "feat" }),
  ]) {
    assert.equal(res.status, 409);
    assert.equal((res.body as unknown as { code: string }).code, PUSH_TARGET_REQUIRED);
  }
  assert.equal(remoteTip("feat"), "");
  assert.equal(remoteTip("develop"), develop);

  const pushed = await push({ to: "same_name", seen_upstream: "origin/develop" });
  assert.equal(pushed.status, 200);
  assert.equal(remoteTip("feat"), head());
  assert.equal(remoteTip("develop"), develop);
  // 次からは聞かない
  assert.deepEqual((await target()).target, { kind: "same", upstream: "origin/feat" });
  commit("feat-2");
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("feat"), head());
});

test("名前のずれたプッシュ: いまの追いかけ先を選ぶとそこへ送り、追いかけ先は変えない（履歴のプッシュも同じ）", async () => {
  const { git, push, act, target, commit, head, remoteTip } = pushSetup();
  git("switch", "-q", "-c", "feat", "--track", "origin/develop");
  commit("feat");
  assert.equal((await push({ to: "upstream", seen_upstream: "origin/develop" })).status, 200);
  assert.equal(remoteTip("develop"), head());
  commit("feat-2");
  assert.equal((await act({ action: "push", branch: "feat", destination: { to: "upstream", seen_upstream: "origin/develop" } })).status, 200);
  assert.equal(remoteTip("develop"), head());
  assert.equal(remoteTip("feat"), "");
  assert.equal((await target()).target.kind, "crossed");
});

test("追いかけ先がリモートから消えた・手元のブランチを追いかけている: 追いかけ先なしと同じに、聞かずに同じ名前へ送る", async () => {
  const { git, push, status, commit, head, remoteTip, removeRemote } = pushSetup();
  git("switch", "-q", "-c", "feat", "main");
  commit("feat");
  await push();
  removeRemote("feat");
  commit("feat-2");
  const gone = await status();
  assert.equal(gone.repo && gone.upstream, null);
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("feat"), head());

  const main = git("rev-parse", "main").trim();
  git("switch", "-q", "-c", "local", "--track", "main");
  commit("local");
  const local = await status();
  assert.equal(local.repo && local.upstream, null);
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("local"), head());
  assert.equal(git("rev-parse", "main").trim(), main);
  assert.equal(remoteTip("main"), main);
});

test("リモートが 1 つだけなら、origin でない名前でも、はじめのプッシュもずれを直すプッシュも通る", async () => {
  const { git, push, status, target, commit, head, remoteTip } = pushSetup("github");
  const develop = remoteTip("develop");
  git("switch", "-q", "-c", "first", "--no-track", "main");
  commit("first");
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("first"), head());
  git("switch", "-q", "-c", "feat", "--track", "github/develop");
  commit("feat");
  assert.equal((await target()).publish_remote, "github");
  assert.equal((await push({ to: "same_name", seen_upstream: "github/develop" })).status, 200);
  assert.equal(remoteTip("feat"), head());
  assert.equal(remoteTip("develop"), develop);
  const st = await status();
  assert.deepEqual(st.repo && [st.publish_remote, st.upstream], ["github", "github/feat"]);
});

test("リモートが 2 つ以上で origin がなければ、どこへも送らずに断る。追いかけ先が同じ名前なら、そこへ送る", async () => {
  const { git, push, status, commit, head, remoteTip } = pushSetup("github");
  git("remote", "add", "fork", bareRemote());
  git("switch", "-q", "-c", "feat", "--no-track", "main");
  commit("feat");
  const st = await status();
  assert.equal(st.repo && st.publish_remote, null);
  const refused = await push();
  assert.equal(refused.status, 400);
  assert.ok(errorOf(refused).includes(NO_PUBLISH_REMOTE));
  assert.equal(remoteTip("feat"), "");
  git("switch", "-q", "main");
  commit("main-2");
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("main"), head());
});

test("送り先に手元にないコミットがあれば、何を取り込めばよいかを添えて断り、何も変えない", async () => {
  const { git, push, target, commit, remoteTip } = pushSetup();
  git("switch", "-q", "-c", "feat", "main");
  commit("ほかの人");
  git("push", "-q", "origin", "feat");
  const others = remoteTip("feat");
  git("switch", "-q", "-C", "feat", "--track", "origin/develop");
  commit("feat");
  const refused = await push({ to: "same_name", seen_upstream: "origin/develop" });
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /「origin\/feat」に、手元にないコミットがあるので、プッシュできません/);
  assert.equal(remoteTip("feat"), others);
  assert.equal((await target()).target.kind, "crossed");
});

test("進んでいる断りに強制プッシュを案内するのは、同じ名前のブランチを追いかけているときだけ（ずれていると、強制プッシュは develop を上書きする）", async () => {
  const { git, push, commit } = pushSetup();
  git("switch", "-q", "-c", "feat", "main");
  commit("feat");
  await push();
  commit("ほかの人");
  git("push", "-q", "origin", "feat", "feat:develop");
  git("reset", "-q", "--hard", "HEAD~1");
  commit("feat-2");
  const refused = async (destination?: PushDestination) => {
    const res = await push(destination);
    assert.equal(res.status, 409);
    assert.match(errorOf(res), /手元にないコミットがあるので、プッシュできません/);
    return errorOf(res).includes("強制プッシュ");
  };
  assert.equal(await refused(), true);
  git("branch", "-q", "--unset-upstream");
  assert.equal(await refused(), false);
  git("branch", "-q", "--set-upstream-to=origin/develop");
  assert.equal(await refused({ to: "same_name", seen_upstream: "origin/develop" }), false);
  assert.equal(await refused({ to: "upstream", seen_upstream: "origin/develop" }), false);
});

test("プッシュの行き先を変える Git の設定や、同じ名前のタグがあっても、選んだ名前のブランチだけに入る", async () => {
  const { dir, git, push, target, commit, head, remoteTip } = pushSetup();
  const [main, develop] = [remoteTip("main"), remoteTip("develop")];
  git("config", "push.default", "upstream");
  git("config", "remote.origin.push", "refs/heads/*:refs/heads/me/*");
  git("switch", "-q", "-c", "feat", "--track", "origin/develop");
  commit("feat");
  git("tag", "feat", "main");
  assert.equal((await push({ to: "same_name", seen_upstream: "origin/develop" })).status, 200);
  assert.equal(remoteTip("feat"), head());
  assert.deepEqual((await target()).target, { kind: "same", upstream: "origin/feat" });
  // 手元の main を追いかけているブランチ（聞かずに送る）と、PR の前のプッシュ
  git("switch", "-q", "-c", "local", "--track", "main");
  commit("local");
  assert.equal((await push()).status, 200);
  assert.equal(remoteTip("local"), head());
  git("switch", "-q", "-c", "pr", "--track", "origin/develop");
  commit("pr");
  await publishBranch(dir, plainGit, "pr", { onlyAhead: true, destination: { to: "same_name", seen_upstream: "origin/develop" } });
  assert.equal(remoteTip("pr"), head());
  assert.deepEqual([remoteTip("main"), remoteTip("develop"), remoteTip("me/feat")], [main, develop, ""]);
});

test("PR の前: 取得したブランチの置き場所を変えた設定でも、進んでいるコミットを送り、最新なら送らない", async () => {
  const { dir, git, commit, head, remoteTip } = pushSetup();
  git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/mirror/*");
  git("fetch", "-q", "origin");
  commit("main-2");
  let pushes = 0;
  const net: RemoteGit = (cwd, opts) => {
    const real = plainGit(cwd, opts);
    return { ...real, run: (args, o) => ((pushes += args[0] === "push" ? 1 : 0), real.run(args, o)) };
  };
  await publishBranch(dir, net, "main", { onlyAhead: true });
  assert.equal(remoteTip("main"), head());
  await publishBranch(dir, net, "main", { onlyAhead: true });
  assert.equal(pushes, 1);
});

test("まだコミットのないリポジトリでも、送り先を読めて、はじめのコミットのあとにプッシュできる", async () => {
  const { api, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const bare = bareRemote();
  git("remote", "add", "origin", bare);
  git("switch", "-q", "--orphan", "first");
  const params = { projectId: project.id };
  assert.deepEqual((await api("GET /api/projects/:projectId/git/push-target", { params, query: {} })).body, { branch: "first", target: { kind: "first" }, several_remotes: false, publish_remote: "origin" });
  const refused = await api("POST /api/projects/:projectId/git/push", { params, body: {} });
  assert.equal(refused.status, 400);
  assert.match(errorOf(refused), /「first」には、プッシュするコミットがありません/);
  commitFile(dir, "b.txt", "b\n", "はじめ");
  assert.equal((await api("POST /api/projects/:projectId/git/push", { params, body: {} })).status, 200);
  assert.equal(gitIn(bare)("rev-parse", "refs/heads/first").trim(), git("rev-parse", "HEAD").trim());
});
