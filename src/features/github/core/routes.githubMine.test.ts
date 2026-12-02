// API のテスト: 全 GitHub の「自分に関わるもの」（Kickoff のプロジェクトの連携先だけを、アカウントごとに 1 回の検索で聞く。GitHub の答えは testServer の ghFake）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";

const node = (repo: string, number: number, updatedAt: string) => ({
  __typename: "PullRequest",
  number,
  title: `${repo}#${number}`,
  state: "OPEN",
  url: `https://github.com/${repo}/pull/${number}`,
  labels: { nodes: [] },
  assignees: { nodes: [] },
  comments: { totalCount: 0 },
  updatedAt,
  repository: { nameWithOwner: repo },
});

/** 連携先の違うプロジェクトを足す（a = o/a・b = o/b でアカウント work・none = 連携先なし・same = 最初のプロジェクトと同じ o/r）。アーカイブ・共通も */
function withProjects() {
  const ctx = setup({ features: ["github"] });
  const { store, ghFake } = ctx;
  const make = (name: string, repo: string | null, account: string | null = null) => {
    const p = store.projects.create({ name, repo_path: `/repo/${name}`, provider: "claude" });
    if (account) store.projects.update(p.id, { github_account: account });
    ghFake.targets[p.repo_path] = repo ? { host: "github.com", repo, headOwner: "o" } : null;
    return p;
  };
  const a = make("a", "o/a");
  const b = make("b", "o/b", "work");
  const none = make("none", null);
  const same = make("same", "o/r");
  const archived = make("archived", "o/x");
  store.projects.update(archived.id, { archived_at: "2026-01-01T00:00:00.000Z" });
  const common = store.projects.create({ name: "共通", repo_path: "/repo/common", provider: "claude", kind: "common" });
  ghFake.targets[common.repo_path] = { host: "github.com", repo: "o/common", headOwner: "o" };
  return { ...ctx, ids: [ctx.project.id, a.id, b.id, none.id, same.id, archived.id, common.id, 9999], a, b };
}

test("全 GitHub の「自分に関わるもの」: アカウントごとに連携先を OR でまとめて 1 回ずつ聞き、更新が新しい順にプロジェクトを添えて返す", async () => {
  const { api, ghFake, project, ids, a, b } = withProjects();
  ghFake.graphql = (_query, vars) => {
    const q = String(vars.q);
    if (q.includes("repo:o/b")) return { search: { pageInfo: { hasNextPage: false }, nodes: [node("o/b", 3, "2026-01-03T00:00:00Z")] } };
    // リポジトリの名前の大文字・小文字は連携先と違ってもよい。続きがあれば truncated
    return { search: { pageInfo: { hasNextPage: true, endCursor: "C" }, nodes: [node("o/r", 1, "2026-01-01T00:00:00Z"), node("O/A", 2, "2026-01-02T00:00:00Z")] } };
  };

  const res = await api("GET /api/github/mine", { query: { kind: "pr", projects: ids.join(",") } });
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.items.map((e) => [e.project_id, e.repo, e.item.number]),
    [
      [b.id, "o/b", 3],
      [a.id, "O/A", 2],
      [project.id, "o/r", 1],
    ],
  );
  assert.equal(res.body.truncated, true);
  assert.deepEqual(res.body.failures, []);
  // 同じアカウントのリポジトリは 1 回（同じリポジトリは重ねない）。アーカイブ・共通・連携先のないプロジェクトは聞かない
  const searches = ghFake.calls.filter((c) => c.kind === "graphql");
  assert.deepEqual(
    searches.map((c) => [c.vars?.q, c.account]),
    [
      ["(repo:o/r OR repo:o/a) is:pr is:open (author:@me OR review-requested:@me OR assignee:@me OR mentions:@me) sort:updated-desc", null],
      ["repo:o/b is:pr is:open (author:@me OR review-requested:@me OR assignee:@me OR mentions:@me) sort:updated-desc", "work"],
    ],
  );
});

test("全 GitHub の「自分に関わるもの」: 聞けなかったアカウントのプロジェクトは理由を添え、ほかは返す。指定の形が違えば 400", async () => {
  const { api, call, ghFake, ids, b } = withProjects();
  ghFake.graphql = (_query, vars) => {
    if (String(vars.q).includes("repo:o/b")) throw new Error("gh: HTTP 401: Bad credentials");
    return { search: { pageInfo: { hasNextPage: false }, nodes: [node("o/a", 2, "2026-01-02T00:00:00Z")] } };
  };
  const res = await api("GET /api/github/mine", { query: { kind: "issue", projects: ids.join(",") } });
  assert.deepEqual(
    res.body.items.map((e) => e.item.number),
    [2],
  );
  assert.deepEqual(
    res.body.failures.map((f) => f.project_ids),
    [[b.id]],
  );
  assert.match(res.body.failures[0].message, /.+/);
  assert.equal(res.body.truncated, false);

  // どのプロジェクトも聞けない（連携先がない）なら GitHub に聞かずに空
  ghFake.calls.length = 0;
  const empty = await api("GET /api/github/mine", { query: { kind: "pr", projects: "9999" } });
  assert.deepEqual(empty.body.items, []);
  assert.equal(ghFake.calls.length, 0);

  assert.equal((await call("GET", "/api/github/mine?kind=pr&projects=")).status, 400);
  assert.equal((await call("GET", "/api/github/mine?kind=pr&projects=1,a")).status, 400);
  assert.equal((await call("GET", "/api/github/mine?kind=discussion&projects=1")).status, 400);
});
