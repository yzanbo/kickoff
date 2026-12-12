// API のテスト: ⌘K のコミットの節（題・本文・番号で探す・最近開いたコミットの題）
import assert from "node:assert/strict";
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
  return { ...ctx, git, commit, search };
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
