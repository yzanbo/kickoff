// API のテスト: コミットの操作（履歴のコミット・コミットのファイルの右クリック）。チェリーピック・リバート・リセット・ファイルを戻す・パッチ・含まれているブランチ・ファイルがあるか
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn, gitRepo, bareRemote, commitFile } from "@/foundation/core/testing/gitRepo";

/** プロジェクトのフォルダに main と最初のコミットを作り、コミットの操作を呼ぶ関数を返す */
function commitSetup(files: Record<string, string> = { "a.txt": "one\n" }) {
  const ctx = setup({ features: ["git"] });
  const { call, project } = ctx;
  const { dir, git } = gitRepo({ dir: project.repo_path, files });
  const base = `/api/projects/${project.id}/git`;
  const act = (body: Record<string, unknown>) => call("POST", `${base}/branch-action`, body);
  const commit = (file: string, content: string, message: string) => {
    commitFile(dir, file, content, message);
    return git("rev-parse", "HEAD").trim();
  };
  const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8");
  return { ...ctx, dir, git, base, act, commit, read };
}

test("チェリーピック・リバート: 変更だけを持ってくる・打ち消す。衝突したら止まり、途中の操作の間はリセットも断る。空になるなら元に戻して断る", async () => {
  const { act, call, base, commit, git, read, dir } = commitSetup();
  git("switch", "-q", "-c", "topic");
  const picked = commit("b.txt", "bee\n", "b を足す");
  const clash = commit("a.txt", "topic\n", "topic で a を変える");
  git("switch", "-q", "main");

  // チェリーピック: b を足したコミットだけが main に載る
  const ok = await act({ action: "cherry_pick", hashes: [picked] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.conflicts, []);
  assert.equal(read("b.txt"), "bee\n");
  assert.equal(git("log", "-1", "--format=%s").trim(), "b を足す");
  // もう入っている変更は空になるので断り、途中の操作を残さない
  const empty = await act({ action: "cherry_pick", hashes: [picked] });
  assert.equal(empty.status, 400);
  assert.equal((await call("GET", `${base}/status`)).body.operation, null);

  // リバート: 打ち消すコミットを作る
  const reverted = await act({ action: "revert", hashes: [git("rev-parse", "HEAD").trim()] });
  assert.equal(reverted.status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "b.txt")));
  assert.match(git("log", "-1", "--format=%s").trim(), /^Revert/);

  // 衝突するチェリーピックは止まって衝突したファイルを返す。途中の間はリセット・チェリーピックを断る
  commit("a.txt", "main\n", "main で a を変える");
  const stopped = await act({ action: "cherry_pick", hashes: [clash] });
  assert.equal(stopped.status, 200);
  assert.deepEqual(stopped.body.conflicts, ["a.txt"]);
  assert.equal(stopped.body.status.operation, "cherry-pick");
  assert.equal((await act({ action: "reset", to: "HEAD", mode: "hard" })).status, 400);
  assert.equal((await act({ action: "revert", hashes: [clash] })).status, 400);
  // 取りやめると元に戻る
  assert.equal((await call("POST", `${base}/operation`, { action: "abort" })).body.status.operation, null);
  assert.equal(read("a.txt"), "main\n");

  // 番号の形でないものは 400
  assert.equal((await act({ action: "cherry_pick", hashes: ["--abort"] })).status, 400);
});

test("マージのコミットのリバート・パッチは 1 つ目の親との差（-m 1）", async () => {
  const { act, call, base, commit, git, read, dir } = commitSetup();
  git("switch", "-q", "-c", "topic");
  commit("t.txt", "tee\n", "t を足す");
  git("switch", "-q", "main");
  commit("m.txt", "em\n", "m を足す");
  git("merge", "-q", "--no-edit", "--no-ff", "topic");
  const merge = git("rev-parse", "HEAD").trim();
  // パッチ: format-patch はマージを出さないので、1 つ目の親との差をメールの形で
  const patch = (await call("GET", `${base}/commits/${merge}/patch`)).body.patch;
  assert.match(patch, /^From [0-9a-f]+ /);
  assert.match(patch, /\+\+\+ b\/t.txt/);
  assert.doesNotMatch(patch, /m.txt/);

  const reverted = await act({ action: "revert", hashes: [merge] });
  assert.equal(reverted.status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "t.txt")));
  assert.equal(read("m.txt"), "em\n");
});

test("いくつかのコミットのチェリーピック・リバート: 並びの順に当て、マージが混ざれば -m 1。衝突したらそこで止まり、続けると残りを当てる。空が混ざれば全部を元に戻して断る", async () => {
  const { act, call, base, commit, git, read, dir } = commitSetup();
  git("switch", "-q", "-c", "topic");
  const one = commit("b.txt", "bee\n", "b を足す");
  const two = commit("c.txt", "see\n", "c を足す");
  const clash = commit("a.txt", "topic\n", "topic で a を変える");
  const after = commit("d.txt", "dee\n", "d を足す");
  git("switch", "-q", "main");
  const subjects = (n: number) => git("log", `-${n}`, "--format=%s").trim().split("\n");

  // 古い順に渡すと、その順にコミットができる
  const picked = await act({ action: "cherry_pick", hashes: [one, two] });
  assert.equal(picked.status, 200);
  assert.deepEqual(subjects(2), ["c を足す", "b を足す"]);
  // リバートは新しい順に渡す
  const reverted = await act({ action: "revert", hashes: [git("rev-parse", "HEAD").trim(), git("rev-parse", "HEAD~1").trim()] });
  assert.equal(reverted.status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "b.txt")) && !fs.existsSync(path.join(dir, "c.txt")));
  assert.match(subjects(1)[0], /^Revert "b を足す"/);

  // 空になるコミットが混ざれば、前に当てたものも取りやめて断る
  const head = git("rev-parse", "HEAD").trim();
  git("cherry-pick", one);
  const beforeEmpty = git("rev-parse", "HEAD").trim();
  const empty = await act({ action: "cherry_pick", hashes: [two, one] });
  assert.equal(empty.status, 400);
  assert.equal(git("rev-parse", "HEAD").trim(), beforeEmpty);
  assert.equal((await call("GET", `${base}/status`)).body.operation, null);
  git("reset", "-q", "--hard", head);

  // 衝突したらそこで止まり、解いて続けると残りも当たる
  commit("a.txt", "main\n", "main で a を変える");
  const stopped = await act({ action: "cherry_pick", hashes: [clash, after] });
  assert.deepEqual(stopped.body.conflicts, ["a.txt"]);
  assert.equal(stopped.body.status.operation, "cherry-pick");
  fs.writeFileSync(path.join(dir, "a.txt"), "both\n");
  git("add", "a.txt");
  const continued = await call("POST", `${base}/operation`, { action: "continue" });
  assert.equal(continued.body.status.operation, null);
  assert.deepEqual(subjects(2), ["d を足す", "topic で a を変える"]);
  assert.equal(read("d.txt"), "dee\n");

  // マージが混ざれば -m 1 を全体に付ける（マージでないコミットもそのまま当たる）
  git("switch", "-q", "-c", "side", head);
  commit("s.txt", "es\n", "s を足す");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-edit", "--no-ff", "side");
  const merge = git("rev-parse", "HEAD").trim();
  const plain = commit("e.txt", "ee\n", "e を足す");
  const mixed = await act({ action: "revert", hashes: [plain, merge] });
  assert.equal(mixed.status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "s.txt")) && !fs.existsSync(path.join(dir, "e.txt")));

  // 同じコミットを 2 回・空の並び・形の違う番号は 400
  assert.equal((await act({ action: "cherry_pick", hashes: [one, one] })).status, 400);
  assert.equal((await act({ action: "cherry_pick", hashes: [] })).status, 400);
  assert.equal((await act({ action: "revert", hashes: [one, "--abort"] })).status, 400);
});

test("リセット: ソフトは変更をステージに、混合は作業場所に残し、ハードは捨てる", async () => {
  const { act, commit, git, read } = commitSetup();
  const first = git("rev-parse", "HEAD").trim();
  commit("a.txt", "two\n", "a を two に");

  const soft = await act({ action: "reset", to: first, mode: "soft" });
  assert.equal(soft.status, 200);
  assert.equal(git("rev-parse", "HEAD").trim(), first);
  assert.deepEqual(soft.body.status.staged.map((f: { path: string }) => f.path), ["a.txt"]);

  git("commit", "-q", "-m", "もう一度");
  const mixed = await act({ action: "reset", to: first, mode: "mixed" });
  assert.deepEqual(mixed.body.status.staged, []);
  assert.deepEqual(mixed.body.status.unstaged.map((f: { path: string }) => f.path), ["a.txt"]);

  const hard = await act({ action: "reset", to: first, mode: "hard" });
  assert.equal(hard.body.status.unstaged.length, 0);
  assert.equal(read("a.txt"), "one\n");

  // 決まった 3 つ以外の仕方・「-」で始まる行き先は 400
  assert.equal((await act({ action: "reset", to: first, mode: "keep" })).status, 400);
  assert.equal((await act({ action: "reset", to: "--hard", mode: "soft" })).status, 400);
});

test("ファイルを戻す: コミットのときの中身にする・親のときの中身にする（足したファイルは消す）・名前を変えたファイルは両方。外のパスは 400", async () => {
  const { act, commit, git, read, dir } = commitSetup({ "a.txt": "one\n", "old.txt": "keep\n" });
  const second = commit("a.txt", "two\n", "a を two に");
  commitFile(dir, "n.txt", "new\n", "n を足す");
  const added = git("rev-parse", "HEAD").trim();
  git("mv", "old.txt", "renamed.txt");
  git("commit", "-q", "-m", "名前を変える");
  const renamed = git("rev-parse", "HEAD").trim();
  commit("a.txt", "three\n", "a を three に");

  // このコミットのときの中身に戻す
  assert.equal((await act({ action: "restore_files", ref: second, paths: ["a.txt"] })).status, 200);
  assert.equal(read("a.txt"), "two\n");
  // この変更を取り消す（親のときの中身。足したファイルは親にないので消える）
  assert.equal((await act({ action: "restore_files", ref: `${added}~1`, paths: ["n.txt"] })).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "n.txt")));
  // 名前の変更を取り消す: 元の名前が戻り、新しい名前は消える
  assert.equal((await act({ action: "restore_files", ref: `${renamed}~1`, paths: ["renamed.txt", "old.txt"] })).status, 200);
  assert.equal(read("old.txt"), "keep\n");
  assert.ok(!fs.existsSync(path.join(dir, "renamed.txt")));
  // ref が null（最初のコミットの取り消し）なら消す
  assert.equal((await act({ action: "restore_files", ref: null, paths: ["a.txt"] })).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, "a.txt")));

  assert.equal((await act({ action: "restore_files", ref: second, paths: ["../x.txt"] })).status, 400);
  assert.equal((await act({ action: "restore_files", ref: second, paths: [] })).status, 400);
});

test("パッチ・含まれているブランチ・ファイルがあるか", async () => {
  const { call, base, commit, git, dir } = commitSetup();
  const first = git("rev-parse", "HEAD").trim();
  const second = commit("b.txt", "bee\n", "b を足す");
  git("tag", "v1", first);
  git("branch", "side", first);
  const remote = bareRemote();
  gitIn(dir)("remote", "add", "origin", remote);
  gitIn(dir)("push", "-q", "origin", `${first}:refs/heads/main`);
  gitIn(dir)("fetch", "-q");
  gitIn(dir)("remote", "set-head", "origin", "main");

  // format-patch の形（最初のコミットも出せる）
  const whole = await call("GET", `${base}/commits/${second}/patch`);
  assert.equal(whole.status, 200);
  assert.match(whole.body.patch, /^From [0-9a-f]+ /);
  assert.match(whole.body.patch, /Subject: \[PATCH\] b を足す/);
  assert.match((await call("GET", `${base}/commits/${first}/patch`)).body.patch, /\+one/);
  // 1 つのファイルの差分
  const one = await call("GET", `${base}/commits/${second}/patch?path=b.txt`);
  assert.match(one.body.patch, /^diff --git a\/b.txt b\/b.txt/);
  assert.equal((await call("GET", `${base}/commits/${second}/patch?path=../x`)).status, 400);
  assert.equal((await call("GET", `${base}/commits/--all/patch`)).status, 400);

  // 含まれているブランチ・リモートのブランチ（origin/HEAD は除く）・タグ
  assert.deepEqual((await call("GET", `${base}/commits/${first}/contains`)).body, { branches: ["main", "side"], remotes: ["origin/main"], tags: ["v1"] });
  assert.deepEqual((await call("GET", `${base}/commits/${second}/contains`)).body, { branches: ["main"], remotes: [], tags: [] });

  // 作業場所にいまファイルがあるか
  assert.deepEqual((await call("GET", `${base}/file-exists?path=b.txt`)).body, { exists: true });
  assert.deepEqual((await call("GET", `${base}/file-exists?path=gone.txt`)).body, { exists: false });
  assert.equal((await call("GET", `${base}/file-exists?path=../x`)).status, 400);
});
