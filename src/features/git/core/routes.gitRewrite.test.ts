// API のテスト: 最新のコミットのメッセージを書き直す・強制プッシュ（--force-with-lease）とその前の見込み（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn, gitRepo, bareRemote, cloneOf, commitFile } from "@/foundation/core/testing/gitRepo";

/** main と最初のコミットを作り、書き直し・強制プッシュを呼ぶ関数を返す */
function rewriteSetup() {
  const ctx = setup({ features: ["git"] });
  const { call, project } = ctx;
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "one\n" } });
  const base = `/api/projects/${project.id}/git`;
  const act = (body: Record<string, unknown>) => call("POST", `${base}/branch-action`, body);
  const preview = async (branch: string, amend = false) => (await call("GET", `${base}/force-push-preview?branch=${encodeURIComponent(branch)}&amend=${amend ? 1 : 0}`)).body;
  const head = () => git("rev-parse", "HEAD").trim();
  return { ...ctx, dir, git, base, act, preview, head };
}

/** リモート（origin）を足して main をプッシュし、追いかけるようにする */
function withRemote(dir: string) {
  const remote = bareRemote();
  gitIn(dir)("remote", "add", "origin", remote);
  gitIn(dir)("push", "-q", "-u", "origin", "main");
  return remote;
}

test("メッセージを書き直す: 最新のコミットだけ・ステージしたものは入れない・空や古いコミットや途中の操作の間は断る", async () => {
  const { act, git, dir, head, call, base } = rewriteSetup();
  commitFile(dir, "b.txt", "bee\n", "b を足す");
  // ステージしたファイルがあっても、書き直したコミットには入らない
  fs.writeFileSync(path.join(dir, "c.txt"), "sea\n");
  git("add", "c.txt");
  const before = head();

  const done = await act({ action: "reword", hash: before, message: "b を足す（直した）\n\n本文も足す" });
  assert.equal(done.status, 200);
  assert.notEqual(head(), before);
  assert.equal(git("log", "-1", "--format=%B").trim(), "b を足す（直した）\n\n本文も足す");
  assert.equal(git("show", "--name-only", "--format=", "HEAD").trim(), "b.txt");
  assert.deepEqual(done.body.status.staged.map((f: { path: string }) => f.path), ["c.txt"]);

  // 古いコミット・もう HEAD でないコミット・空のメッセージ・「-」で始まる指定は断る
  const parent = git("rev-parse", "HEAD~1").trim();
  assert.equal((await act({ action: "reword", hash: parent, message: "x" })).status, 400);
  assert.equal((await act({ action: "reword", hash: before, message: "x" })).status, 400);
  assert.equal((await act({ action: "reword", hash: head(), message: "  \n" })).status, 400);
  assert.equal((await act({ action: "reword", hash: "-amend", message: "x" })).status, 400);

  // ブランチから外れているときは断る
  git("switch", "-q", "--detach");
  assert.equal((await act({ action: "reword", hash: head(), message: "x" })).status, 400);
  git("switch", "-q", "main");

  // 途中の操作（衝突で止まったマージ）の間は断る
  git("restore", "--staged", "c.txt");
  fs.rmSync(path.join(dir, "c.txt"));
  git("switch", "-q", "-c", "side", "HEAD~1");
  commitFile(dir, "b.txt", "side\n", "side で b");
  git("switch", "-q", "main");
  assert.equal((await act({ action: "merge", branch: "side" })).body.conflicts.length, 1);
  const refused = await act({ action: "reword", hash: head(), message: "x" });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /途中/);
  assert.equal((await call("POST", `${base}/operation`, { action: "abort" })).status, 200);
});

test("強制プッシュ: 見込みはリモートから消えるコミットを数え、書き直したあとに上書きできる", async () => {
  const { act, preview, dir, git, head } = rewriteSetup();
  const remote = withRemote(dir);
  commitFile(dir, "b.txt", "bee\n", "b を足す");
  git("push", "-q");
  const pushed = head();

  // 書き直す前（amend）: もうプッシュ済みで、書き直すと元のコミットがリモートから消える
  const before = await preview("main", true);
  assert.equal(before.upstream, "origin/main");
  assert.equal(before.upstream_hash, pushed);
  assert.equal(before.pushed, true);
  assert.equal(before.lost, 1);
  assert.deepEqual(before.lost_commits, [{ hash: pushed, subject: "b を足す" }]);
  // 書き直さないなら消えるものはない
  assert.equal((await preview("main")).lost, 0);

  assert.equal((await act({ action: "reword", hash: pushed, message: "b を足す（直した）" })).status, 200);
  // 分かれた（手元にもリモートにも相手にないコミットがある）
  const after = await preview("main");
  assert.equal(after.pushed, false);
  assert.equal(after.lost, 1);
  assert.equal(after.lost_commits[0].hash, pushed);

  // ほかのリモートのブランチにも残るコミットは、消えるに数えない
  gitIn(dir)("push", "-q", "origin", `${pushed}:refs/heads/backup`);
  gitIn(dir)("fetch", "-q");
  assert.equal((await preview("main")).lost, 0);

  const forced = await act({ action: "force_push", branch: "main", expect: after.upstream_hash });
  assert.equal(forced.status, 200);
  assert.equal(gitIn(remote)("rev-parse", "main").trim(), head());
  assert.equal(forced.body.status.ahead, 0);
  assert.equal(forced.body.status.behind, 0);

  // 追いかけ先のないブランチは見込みも空で、強制プッシュは断る
  git("switch", "-q", "-c", "local-only");
  assert.deepEqual(await preview("local-only"), { upstream: null, upstream_hash: null, pushed: false, lost: 0, lost_commits: [] });
  assert.equal((await act({ action: "force_push", branch: "local-only", expect: head() })).status, 400);
});

test("強制プッシュ: 追いかけ先と同じ形の名前の手元のブランチがあっても、名前に「/」が入るリモートでも、消えるコミットを数えて、追いかけ先へ送る", async () => {
  const { act, preview, dir, git, head } = rewriteSetup();
  const remote = withRemote(dir);
  git("remote", "rename", "origin", "team/x");
  commitFile(dir, "b.txt", "bee\n", "b を足す");
  git("push", "-q");
  const pushed = head();
  git("branch", "--no-track", "team/x/main");
  git("reset", "-q", "--hard", "HEAD~1");
  commitFile(dir, "c.txt", "sea\n", "c を足す");
  const seen = await preview("main");
  assert.deepEqual([seen.upstream, seen.upstream_hash, seen.lost], ["team/x/main", pushed, 1]);
  assert.equal((await act({ action: "force_push", branch: "main", expect: seen.upstream_hash })).status, 200);
  assert.equal(gitIn(remote)("rev-parse", "main").trim(), head());
  // リモートから消えて、設定だけが残っている
  git("update-ref", "-d", "refs/remotes/team/x/main");
  assert.equal((await preview("main")).upstream, null);
  assert.equal((await act({ action: "force_push", branch: "main", expect: head() })).status, 400);
});

test("強制プッシュ: 取ってきたブランチを、リモートの名前と違う所に記録する設定でも、消えるコミットを数えて、追いかけ先へ送る", async () => {
  const { act, preview, dir, git, head } = rewriteSetup();
  const remote = withRemote(dir);
  commitFile(dir, "b.txt", "bee\n", "b を足す");
  git("push", "-q");
  git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/zz/*");
  git("update-ref", "-d", "refs/remotes/origin/main");
  git("fetch", "-q");
  const pushed = head();
  git("reset", "-q", "--hard", "HEAD~1");
  commitFile(dir, "c.txt", "sea\n", "c を足す");
  const seen = await preview("main");
  assert.deepEqual([seen.upstream, seen.upstream_hash, seen.lost], ["origin/main", pushed, 1]);
  assert.equal((await act({ action: "force_push", branch: "main", expect: seen.upstream_hash })).status, 200);
  assert.equal(gitIn(remote)("rev-parse", "main").trim(), head());
});

test("強制プッシュ: 確かめたあとにほかの人がプッシュしていたら上書きせずに断る", async () => {
  const { act, preview, dir, head } = rewriteSetup();
  const remote = withRemote(dir);
  commitFile(dir, "b.txt", "bee\n", "手元で b");
  const seen = await preview("main");

  // 確かめたあとで、別の場所からプッシュが入る（裏の自動のフェッチで追いかけ先も動く）
  const other = cloneOf(remote);
  commitFile(other.dir, "c.txt", "sea\n", "ほかの人の c");
  other.git("push", "-q", "origin", "main");
  const theirs = other.git("rev-parse", "HEAD").trim();
  gitIn(dir)("fetch", "-q");

  const refused = await act({ action: "force_push", branch: "main", expect: seen.upstream_hash });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /ほかのプッシュが入っています/);
  assert.equal(gitIn(remote)("rev-parse", "main").trim(), theirs);

  // 取り直した見込みでは、ほかの人のコミットが消えるに数えられる（それで確かめれば上書きできる）
  const again = await preview("main");
  assert.equal(again.lost, 1);
  assert.equal(again.lost_commits[0].subject, "ほかの人の c");
  assert.equal((await act({ action: "force_push", branch: "main", expect: again.upstream_hash })).status, 200);
  assert.equal(gitIn(remote)("rev-parse", "main").trim(), head());
});
