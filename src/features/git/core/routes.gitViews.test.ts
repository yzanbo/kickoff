// API のテスト: 履歴の詳細の見方（比べる・そのコミットのときのファイルの中身）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitRepo, commitFile } from "@/foundation/core/testing/gitRepo";

/** プロジェクトのフォルダに main と最初のコミットを作り、履歴の受け口を呼ぶ口を返す */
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
