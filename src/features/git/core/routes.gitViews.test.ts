// API のテスト: 履歴の見方（比べる・そのコミットのときのファイルの中身・ファイルの履歴）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitLog } from "@/features/git/core/history";
import { gitRepo, commitFile } from "@/foundation/core/testing/gitRepo";
import { runCommand } from "@/foundation/core/system/exec";

/** プロジェクトのフォルダに main と最初のコミットを作り、履歴のルートを呼ぶ関数を返す */
function historySetup(files: Record<string, string> = { "a.txt": "one\n" }) {
  const ctx = setup({ features: ["git"] });
  const { call, project } = ctx;
  const { dir, git } = gitRepo({ dir: project.repo_path, files });
  const base = `/api/projects/${project.id}/git`;
  const commit = (file: string, content: string, message: string) => {
    commitFile(dir, file, content, message);
    return git("rev-parse", "HEAD").trim();
  };
  const get = async (url: string) => (await call("GET", `${base}${url}`)).body;
  return { ...ctx, dir, git, base, commit, get };
}

test("比べる: 2 つのコミットの間・いまの作業場所（コミットしていない変更と未追跡のファイルも）との違いのファイルと差分。番号の形でなければ 400", async () => {
  const { call, base, commit, git, dir, get } = historySetup();
  const first = git("rev-parse", "HEAD").trim();
  commit("b.txt", "bee\n", "b を足す");
  git("mv", "a.txt", "c.txt");
  git("commit", "-q", "-m", "a を c に");
  const last = git("rev-parse", "HEAD").trim();

  // 2 つのコミット（古い方 → 新しい方）
  const between = await get(`/compare?from=${first}&to=${last}`);
  assert.deepEqual(between.files, [
    { path: "b.txt", kind: "A" },
    { old_path: "a.txt", path: "c.txt", kind: "R" },
  ]);
  assert.match((await get(`/compare/diff?from=${first}&to=${last}&path=b.txt`)).diff, /^\+bee$/m);

  // いまの作業場所（ステージした変更・していない変更・未追跡のファイル。.gitignore で外したものは出さない）
  fs.writeFileSync(path.join(dir, "b.txt"), "bee\nmore\n");
  fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), "ignored.txt\n");
  fs.writeFileSync(path.join(dir, "ignored.txt"), "x\n");
  git("add", ".gitignore");
  const now = await get(`/compare?from=${last}`);
  assert.deepEqual(now.files, [
    { path: ".gitignore", kind: "A" },
    { path: "b.txt", kind: "M" },
    { path: "new.txt", kind: "U" },
  ]);
  assert.match((await get(`/compare/diff?from=${last}&path=b.txt`)).diff, /^\+more$/m);
  assert.match((await get(`/compare/diff?from=${last}&path=new.txt`)).diff, /^\+new$/m);
  // 古いコミットとなら、そのあとのコミットの変更もまとめて違いになる
  assert.match((await get(`/compare/diff?from=${first}&path=b.txt`)).diff, /^\+more$/m);

  assert.equal((await call("GET", `${base}/compare?from=--cached`)).status, 400);
  assert.equal((await call("GET", `${base}/compare?from=${first}&to=HEAD`)).status, 400);
  assert.equal((await call("GET", `${base}/compare/diff?from=${first}&path=../x`)).status, 400);
});

test("そのコミットのときのファイルの中身: 中身・消したファイルはない・バイナリと大きいファイルは中身を出さない。外のパス・番号の形でなければ 400", async () => {
  const { call, base, commit, git, dir, get } = historySetup();
  const first = git("rev-parse", "HEAD").trim();
  const changed = commit("a.txt", "two\n", "a を変える");
  fs.writeFileSync(path.join(dir, "bin.dat"), Buffer.from([0, 1, 2, 3]));
  fs.writeFileSync(path.join(dir, "big.txt"), "x".repeat(1_000_001));
  git("add", ".");
  git("rm", "-q", "a.txt");
  git("commit", "-q", "-m", "a を消す・大きいファイルを足す");
  const removed = git("rev-parse", "HEAD").trim();

  assert.deepEqual(await get(`/commits/${first}/file?path=a.txt`), { content: "one\n", binary: false, truncated: false, exists: true });
  assert.equal((await get(`/commits/${changed}/file?path=a.txt`)).content, "two\n");
  assert.deepEqual(await get(`/commits/${removed}/file?path=a.txt`), { content: "", binary: false, truncated: false, exists: false });
  assert.deepEqual(await get(`/commits/${removed}/file?path=bin.dat`), { content: "", binary: true, truncated: false, exists: true });
  assert.deepEqual(await get(`/commits/${removed}/file?path=big.txt`), { content: "", binary: false, truncated: true, exists: true });

  assert.equal((await call("GET", `${base}/commits/${first}/file?path=../x`)).status, 400);
  assert.equal((await call("GET", `${base}/commits/HEAD/file?path=a.txt`)).status, 400);
});

test("ファイルの履歴: そのファイルを変えたコミットだけを、名前を変える前もたどり、そのときの名前を添える。ページ送りも絞ったまま。外のパスは 400", async () => {
  const { call, base, commit, git, dir, get } = historySetup();
  commit("a.txt", "two\n", "a を変える");
  commit("other.txt", "o\n", "ほかのファイル");
  git("mv", "a.txt", "b.txt");
  git("commit", "-q", "-m", "a を b に");
  commit("b.txt", "three\n", "b を変える");

  const log = await get(`/log?path=b.txt`);
  assert.deepEqual(
    log.commits.map((c: { subject: string; file_path?: string }) => [c.subject, c.file_path]),
    [
      ["b を変える", "b.txt"],
      ["a を b に", "b.txt"],
      ["a を変える", "a.txt"],
      ["init", "a.txt"],
    ],
  );
  assert.equal(log.more, false);
  // 親は本当の親のまま（「ほかのファイル」は絞った表にない）
  assert.deepEqual(log.commits[1].parents, [git("rev-parse", "HEAD~2").trim()]);
  // ページ送り: 絞ったうえで skip 件目から（名前を変えたコミットを飛ばしても、前の名前の履歴は抜けない）
  const paged = await gitLog(dir, 1, 2, "b.txt");
  assert.deepEqual(paged.commits.map((c) => c.subject), ["a を b に", "a を変える"]);
  assert.equal(paged.more, true);
  assert.deepEqual((await gitLog(dir, 2, 1, "b.txt")).commits.map((c) => [c.subject, c.file_path]), [["a を変える", "a.txt"]]);
  assert.deepEqual((await get(`/log?path=b.txt&skip=3`)).commits.map((c: { subject: string }) => c.subject), ["init"]);
  // 絞らなければ、どのコミットにも名前を付けない
  assert.ok((await get(`/log`)).commits.every((c: { file_path?: string }) => c.file_path === undefined));

  assert.equal((await call("GET", `${base}/log?path=../x`)).status, 400);
});

test("履歴の移動: ブランチの先端を含むページまで、通常の履歴と同じ並びで読む", async () => {
  const { call, base, dir, git, get } = historySetup();
  const first = git("rev-parse", "HEAD").trim();
  const history = Array.from({ length: 205 }, (_, i) => {
    const parent = i === 0 ? `from ${first}\n` : "";
    return `commit refs/heads/main\ncommitter Test <test@example.com> ${1_800_000_000 + i} +0000\ndata 1\nx\n${parent}\n`;
  });
  await runCommand("git", ["fast-import", "--quiet"], { cwd: dir, input: history.join("") });
  git("branch", "older", "HEAD~200");
  const hash = git("rev-parse", "older").trim();

  const firstPage = await get("/log");
  assert.equal(firstPage.commits.length, 200);
  assert.ok(firstPage.commits.every((commit: { hash: string }) => commit.hash !== hash));
  assert.deepEqual(await get(`/log-through?hash=${firstPage.commits[0].hash}`), firstPage);
  const nextPage = await get("/log?skip=200");
  assert.equal(nextPage.commits[0].hash, hash);
  assert.deepEqual(await get(`/log-through?hash=${hash}`), { commits: [...firstPage.commits, ...nextPage.commits], more: false });
  assert.equal(await get(`/log-through?hash=${"0".repeat(40)}`), null);
  assert.equal((await call("GET", `${base}/log-through?hash=--all`)).status, 400);
  assert.equal(git("branch", "--show-current").trim(), "main");
});
