// API のテスト: 全 GitHub の「自分に関わるもの」（Kickoff のプロジェクトの連携先だけを、アカウントごとに 1 回の検索で聞く。GitHub の答えは testServer の ghFake）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";

const node = (repo: string, number: number, updatedAt: string, people: { author?: string; assignees?: string[] } = {}) => ({
  __typename: "PullRequest",
  number,
  title: `${repo}#${number}`,
  state: "OPEN",
  url: `https://github.com/${repo}/pull/${number}`,
  author: people.author ? { login: people.author } : null,
  labels: { nodes: [] },
  assignees: { nodes: (people.assignees ?? []).map((login) => ({ login })) },
  comments: { totalCount: 0 },
  updatedAt,
  repository: { nameWithOwner: repo },
});

/** 役割ごとの別名の検索の答え（当たったものの URL だけ） */
const hits = (...urls: string[]) => ({ nodes: urls.map((url) => ({ url })) });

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

test("全 GitHub の「自分に関わるもの」: 行ごとの役割は、作成・担当を答えの作者・担当とログイン名から、レビュー依頼・メンションを同じ頼みの別名の検索から決める", async () => {
  const { api, ghFake, ids } = withProjects();
  const url = (n: number) => `https://github.com/o/a/pull/${n}`;
  ghFake.graphql = (_query, vars) => {
    if (String(vars.q).includes("repo:o/b")) return { viewer: { login: "work" }, search: { pageInfo: { hasNextPage: false }, nodes: [] } };
    return {
      viewer: { login: "Me" },
      search: {
        pageInfo: { hasNextPage: false },
        nodes: [
          // ログイン名の大文字・小文字は区別しない
          node("o/a", 1, "2026-01-04T00:00:00Z", { author: "me" }),
          node("o/a", 2, "2026-01-03T00:00:00Z", { author: "other", assignees: ["x", "ME"] }),
          node("o/a", 3, "2026-01-02T00:00:00Z", { author: "me", assignees: ["me"] }),
          node("o/a", 4, "2026-01-01T00:00:00Z", { author: "other" }),
        ],
      },
      review_requested: hits(url(3), url(4)),
      mentioned: hits(url(4)),
    };
  };
  const res = await api("GET /api/github/mine", { query: { kind: "pr", projects: ids.join(",") } });
  assert.deepEqual(
    res.body.items.map((e) => [e.item.number, e.roles]),
    [
      [1, ["created"]],
      [2, ["assigned"]],
      [3, ["assigned", "created", "review_requested"]],
      [4, ["review_requested", "mentioned"]],
    ],
  );
  // 役割の検索は同じ 1 回の頼みの中（gh を動かす回数は増えない）。文は全体と同じ範囲で、役割の語だけが違う
  const search = ghFake.calls.find((c) => c.kind === "graphql" && String(c.vars?.q).includes("repo:o/a"));
  assert.equal(ghFake.calls.filter((c) => c.kind === "graphql").length, 2);
  assert.equal(search?.vars?.review_requested, "(repo:o/r OR repo:o/a) is:pr is:open review-requested:@me sort:updated-desc");
  assert.equal(search?.vars?.mentioned, "(repo:o/r OR repo:o/a) is:pr is:open mentions:@me sort:updated-desc");
  assert.match(search?.detail ?? "", /review_requested: search\(query: \$review_requested/);

  // issue にレビュー依頼はないので、メンションだけを別名で聞く
  ghFake.calls.length = 0;
  await api("GET /api/github/mine", { query: { kind: "issue", projects: ids.join(",") } });
  const issue = ghFake.calls.find((c) => c.kind === "graphql" && String(c.vars?.q).includes("repo:o/a"));
  assert.deepEqual(Object.keys(issue?.vars ?? {}).sort(), ["first", "mentioned", "q"]);
});

/** GitHub Actions の実行（REST の workflow run） */
const rawRun = (repo: string, id: number, branch: string, conclusion: string | null, updatedAt: string) => ({
  id,
  name: "CI",
  run_number: id,
  run_attempt: 1,
  display_title: `run ${id}`,
  head_branch: branch,
  head_sha: `sha${id}`,
  event: "push",
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  html_url: `https://github.com/${repo}/actions/runs/${id}`,
  pull_requests: [],
  created_at: updatedAt,
  updated_at: updatedAt,
});

/** 実行の一覧の答え（total は実行の総数） */
const runsAnswer = (etag: string | null, total: number, runs: ReturnType<typeof rawRun>[]) => ({ status: 200, etag, body: { total_count: total, workflow_runs: runs } });

test("全 GitHub の「失敗している実行」: 連携先のリポジトリごとに新しい 100 件を聞き、組ごとの最新が落ちているものを終わったのが新しい順にプロジェクトを添えて返す", async () => {
  const { api, ghFake, project, ids, a } = withProjects();
  ghFake.rest = (p) => {
    if (p.startsWith("repos/o/r/actions/runs?"))
      return runsAnswer("R1", 3, [rawRun("o/r", 12, "main", "success", "2026-01-02T00:00:00Z"), rawRun("o/r", 11, "main", "failure", "2026-01-01T00:00:00Z"), rawRun("o/r", 10, "feat", "failure", "2026-01-01T00:00:00Z")]);
    if (p.startsWith("repos/o/a/actions/runs?")) return runsAnswer("A1", 500, [rawRun("o/a", 20, "main", "failure", "2026-01-03T00:00:00Z")]);
    if (p.startsWith("repos/o/b/actions/runs?")) return runsAnswer(null, 0, []);
    throw new Error(`思わぬ頼み: ${p}`);
  };

  const res = await api("GET /api/github/failing-runs", { query: { projects: ids.join(",") } });
  assert.equal(res.status, 200);
  // o/r の main は落ちたあと通ったので出さない。同じリポジトリのプロジェクト（same）は先のプロジェクトの行
  assert.deepEqual(
    res.body.runs.map((e) => [e.project_id, e.repo, e.run.id, e.run.branch]),
    [
      [a.id, "o/a", 20, "main"],
      [project.id, "o/r", 10, "feat"],
    ],
  );
  // 実行の総数が 1 回で読んだ数より多いリポジトリがあれば truncated
  assert.equal(res.body.truncated, true);
  assert.deepEqual(res.body.failures, []);
  // リポジトリごとに 1 回（同じリポジトリは重ねない）、プロジェクトのアカウントで。アーカイブ・共通・連携先のないプロジェクトは聞かない
  const rest = () => ghFake.calls.filter((c) => c.kind === "rest");
  assert.deepEqual(
    rest().map((c) => [c.detail, c.account, c.etag]),
    [
      ["repos/o/r/actions/runs?per_page=100", null, null],
      ["repos/o/a/actions/runs?per_page=100", null, null],
      ["repos/o/b/actions/runs?per_page=100", "work", null],
    ],
  );

  // 聞き直すときは覚えた ETag を添え、変わっていなければ（304）覚えた一覧から決める
  ghFake.calls.length = 0;
  const changed = ghFake.rest;
  ghFake.rest = (p, etag) => (etag ? { status: 304, etag, body: null } : changed(p, etag));
  const again = await api("GET /api/github/failing-runs", { query: { projects: ids.join(",") } });
  assert.deepEqual(
    rest().map((c) => c.etag),
    ["R1", "A1", null],
  );
  assert.deepEqual(
    again.body.runs.map((e) => e.run.id),
    [20, 10],
  );
});

test("全 GitHub の「失敗している実行」: 聞けなかったリポジトリのプロジェクトは理由を添え、ほかは返す。指定の形が違えば 400", async () => {
  const { api, call, ghFake, ids, b } = withProjects();
  ghFake.rest = (p) => {
    if (p.startsWith("repos/o/b/")) throw new Error("gh: HTTP 401: Bad credentials");
    const runs = p.startsWith("repos/o/a/") ? [rawRun("o/a", 20, "main", "failure", "2026-01-03T00:00:00Z")] : [];
    return runsAnswer(null, runs.length, runs);
  };
  const res = await api("GET /api/github/failing-runs", { query: { projects: ids.join(",") } });
  assert.deepEqual(
    res.body.runs.map((e) => e.run.id),
    [20],
  );
  assert.deepEqual(
    res.body.failures.map((f) => f.project_ids),
    [[b.id]],
  );
  assert.equal(res.body.truncated, false);

  // どのプロジェクトも聞けない（連携先がない）なら GitHub に聞かずに空
  ghFake.calls.length = 0;
  const empty = await api("GET /api/github/failing-runs", { query: { projects: "9999" } });
  assert.deepEqual(empty.body.runs, []);
  assert.equal(ghFake.calls.length, 0);

  assert.equal((await call("GET", "/api/github/failing-runs?projects=")).status, 400);
  assert.equal((await call("GET", "/api/github/failing-runs?projects=1,a")).status, 400);
});
