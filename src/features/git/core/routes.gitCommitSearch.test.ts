// API のテスト: ⌘K のコミットの節（題・本文・番号で探す・最近開いたコミットの題）とブランチの節（名前といまのブランチか）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { gitIn, gitRepo, commitFile } from "@/foundation/core/testing/gitRepo";

/** プロジェクトのフォルダに main と、題・本文の違うコミットを作る */
function searchSetup() {
  const ctx = setup({ features: ["git"] });
  const { dir } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "one\n" } });
  const git = gitIn(dir);
  const commit = (file: string, content: string, message: string) => {
    commitFile(dir, file, content, message);
    return git("rev-parse", "HEAD").trim();
  };
  const search = async (q: string) => (await ctx.api("GET /api/projects/:projectId/git/commit-search", { params: { projectId: ctx.project.id }, query: { q } })).body;
  return { ...ctx, dir, git, commit, search };
}

test("コミットを探す: 題は表記の揺れと飛び飛びでも当て、本文だけで当たったものは本文も返す。番号は頭から。よく合う順", async () => {
  const { commit, search, git } = searchSetup();
  const docker = commit("b.txt", "bee\n", "ドッカーの設定を足す");
  const login = commit("c.txt", "see\n", "LoginForm を直す\n\nパスワードの欄が空のとき送らない");
  const exact = commit("d.txt", "dee\n", "login");

  // ひらがなで打ってもカタカナの題に当たる
  assert.deepEqual((await search("どっかー")).commits.map((c) => c.hash), [docker]);
  // 題がぴったりのものが先、頭から当たるものが次（本文は返さない）
  const byName = await search("login");
  assert.deepEqual(byName.commits.map((c) => c.hash), [exact, login]);
  assert.equal(byName.commits[1].body, undefined);
  assert.equal(byName.truncated, false);
  // 飛び飛び（lgnfrm）でも題に当たる
  assert.deepEqual((await search("lgnfrm")).commits.map((c) => c.hash), [login]);
  // 本文だけで当たったものは、本文も返す（⌘K が同じ照合で並べ直すため）
  const byBody = await search("パスワード");
  assert.deepEqual(byBody.commits.map((c) => c.hash), [login]);
  assert.match(byBody.commits[0].body ?? "", /パスワードの欄/);
  // 番号は頭から（4 文字から）。途中の文字・題の合わない番号では当てない
  assert.deepEqual((await search(docker.slice(0, 7))).commits.map((c) => c.hash), [docker]);
  assert.deepEqual((await search(docker.slice(3, 10))).commits, []);
  // 履歴と同じ範囲（ほかのブランチのコミットも）
  git("switch", "-q", "-c", "topic");
  const topic = commit("e.txt", "eee\n", "topic だけの変更");
  git("switch", "-q", "main");
  assert.deepEqual((await search("topic")).commits.map((c) => c.hash), [topic]);
  // 空の言葉は探さない
  assert.deepEqual(await search("  "), { commits: [], truncated: false });
});

test("コミットを探す: 探したあとにコミット・リセット・退避で範囲の参照が動いたら、覚えた記録でなく新しい範囲で探す", async () => {
  const { dir, git, commit, search } = searchSetup();
  const hashes = async (q: string) => (await search(q)).commits.map((c) => c.hash);
  const login = commit("b.txt", "bee\n", "ログインを直す");
  assert.deepEqual(await hashes("ログイン"), [login]);
  // コミットしたら（HEAD が進む）新しいコミットも探す
  const logout = commit("c.txt", "see\n", "ログアウトを足す");
  assert.deepEqual(await hashes("ログアウト"), [logout]);
  // リセットしたら（HEAD が戻る）どの参照からもたどれなくなったコミットは出さない
  git("reset", "-q", "--hard", "HEAD~1");
  assert.deepEqual(await hashes("ログアウト"), []);
  // 退避したら（HEAD は動かない）退避のコミットも探す
  fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
  git("stash", "-q");
  assert.deepEqual(await hashes("WIP on main"), [git("rev-parse", "refs/stash").trim()]);
});

test("最近開いたコミットの題: 番号の順に返し、もうないコミット・番号の形でないものは返さない", async () => {
  const { api, project, commit } = searchSetup();
  const first = commit("b.txt", "bee\n", "1 つ目");
  const second = commit("c.txt", "see\n", "2 つ目");
  const subjects = async (hashes: string) => (await api("GET /api/projects/:projectId/git/commit-subjects", { params: { projectId: project.id }, query: { hashes } })).body;
  const got = await subjects([second.slice(0, 10), "0123456789abcdef0123456789abcdef01234567", "--all", first].join(","));
  assert.deepEqual(
    got.map((c) => [c.hash, c.subject]),
    [
      [second, "2 つ目"],
      [first, "1 つ目"],
    ],
  );
  assert.match(got[0].date, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(await subjects(""), []);
});

test("⌘K のブランチ: 手元のブランチの名前といまのブランチかを名前の順に返す（履歴の左の一覧と同じ名前と印。リモートのブランチは返さない）", async () => {
  const { api, project, git } = searchSetup();
  git("branch", "topic");
  git("branch", "feat/x");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const names = (await api("GET /api/projects/:projectId/git/branch-names", { params: { projectId: project.id } })).body;
  assert.deepEqual(names, [
    { name: "feat/x", current: false },
    { name: "main", current: true },
    { name: "topic", current: false },
  ]);
  const refs = (await api("GET /api/projects/:projectId/git/refs", { params: { projectId: project.id } })).body;
  assert.deepEqual(
    names,
    refs.branches.map(({ name, current }) => ({ name, current })),
  );
});
