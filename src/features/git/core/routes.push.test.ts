// API のテスト: プッシュの送り先（追いかけ先の名前がずれたブランチを、黙って別のブランチへ送らない）
import assert from "node:assert/strict";
import { test } from "vitest";
import { PUSH_TARGET_REQUIRED, type PushDestination } from "@shared/git/pushTarget";
import { setup } from "@/app/core/testing/testServer";
import { bareRemote, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";

/** main と develop を origin にプッシュしたプロジェクト */
function pushSetup() {
  const { api, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const bare = bareRemote();
  git("remote", "add", "origin", bare);
  git("branch", "develop");
  git("push", "-q", "-u", "origin", "main", "develop");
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
      git("fetch", "-q", "--prune", "origin");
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
  assert.deepEqual(await target(), { branch: "feat", target: { kind: "first" }, several_remotes: false });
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

test("まだコミットのないリポジトリでも、送り先を読めて、はじめのコミットのあとにプッシュできる", async () => {
  const { api, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const bare = bareRemote();
  git("remote", "add", "origin", bare);
  git("switch", "-q", "--orphan", "first");
  const params = { projectId: project.id };
  assert.deepEqual((await api("GET /api/projects/:projectId/git/push-target", { params, query: {} })).body, { branch: "first", target: { kind: "first" }, several_remotes: false });
  commitFile(dir, "b.txt", "b\n", "はじめ");
  assert.equal((await api("POST /api/projects/:projectId/git/push", { params, body: {} })).status, 200);
  assert.equal(gitIn(bare)("rev-parse", "refs/heads/first").trim(), git("rev-parse", "HEAD").trim());
});
