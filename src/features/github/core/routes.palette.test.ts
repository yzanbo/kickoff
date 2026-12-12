// API のテスト: ⌘K の PR・Issue・CI の実行（最後に読んだもの・打った言葉で探す・番号 / ID で引く・CI の実行の頁。GitHub の答えは testServer の ghFake）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { CiRunPage, CiRunSet, CiSeenRuns } from "@shared/github/ciTypes";
import type { GitHubItemList, GitHubItemPage, GitHubSeenItems } from "@shared/github/types";
import { setup } from "@/app/core/testing/testServer";

const node = (n: number, typename: "Issue" | "PullRequest" = "Issue") => ({
  __typename: typename,
  number: n,
  title: `#${n}`,
  state: "OPEN",
  url: `u${n}`,
  labels: { nodes: [] },
  assignees: { nodes: [] },
  comments: { totalCount: 0 },
});
const searchAnswer = (nodes: ReturnType<typeof node>[]) => ({ search: { issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } });
const numbers = (body: unknown) => (body as GitHubItemList | GitHubItemPage | GitHubSeenItems).items.map((i) => `${i.kind}:${i.number}`);

test("⌘K の PR・Issue: 一覧と検索で読んだものを覚え、GitHub に聞かずに返す。検索は状態を問わず、打った言葉の OR などは外す", async () => {
  const { call, project, ghFake } = setup({ features: ["github"] });
  const base = `/api/projects/${project.id}/github`;
  assert.deepEqual((await call("GET", `${base}/seen`)).body, { repo: "o/r", items: [] } satisfies GitHubSeenItems);

  ghFake.graphql = () => searchAnswer([node(1), node(2)]);
  await call("GET", `${base}/items?kind=issue`);
  ghFake.calls.length = 0;
  assert.deepEqual(numbers((await call("GET", `${base}/seen`)).body), ["issue:2", "issue:1"]);
  assert.equal(ghFake.calls.length, 0);

  ghFake.graphql = () => searchAnswer([node(7, "PullRequest")]);
  const found = await call("GET", `${base}/find?kind=pr&q=${encodeURIComponent("fix OR repo:x/y")}`);
  assert.deepEqual(numbers(found.body), ["pr:7"]);
  assert.deepEqual(
    ghFake.calls.map((c) => [c.kind, c.vars?.q, c.vars?.after ?? null]),
    [["graphql", "repo:o/r is:pr fix repox/y", null]],
  );
  ghFake.calls.length = 0;
  await call("GET", `${base}/find?kind=pr&q=fix&cursor=CUR`);
  assert.equal(ghFake.calls[0]?.vars?.after, "CUR");
  assert.deepEqual(numbers((await call("GET", `${base}/seen`)).body), ["pr:7", "issue:2", "issue:1"]);
  assert.equal((await call("GET", `${base}/find?kind=discussion&q=a`)).status, 400);
});

test("⌘K の PR・Issue: 番号だけで探すと、検索に出なくてもその番号のものを先頭に足す（種類が違えば足さない。覚えていれば聞かない）", async () => {
  const { call, project, ghFake } = setup({ features: ["github"] });
  const base = `/api/projects/${project.id}/github`;
  ghFake.graphql = (query) => (query.includes("issueOrPullRequest") ? { repository: { n12: node(12, "PullRequest") } } : searchAnswer([node(7, "PullRequest")]));
  assert.deepEqual(numbers((await call("GET", `${base}/find?kind=pr&q=${encodeURIComponent("#12")}`)).body), ["pr:12", "pr:7"]);
  assert.deepEqual(
    ghFake.calls.map((c) => c.vars?.q ?? "lookup"),
    ["repo:o/r is:pr 12", "lookup"],
  );

  ghFake.calls.length = 0;
  ghFake.graphql = () => searchAnswer([node(3)]);
  assert.deepEqual(numbers((await call("GET", `${base}/find?kind=issue&q=12`)).body), ["issue:3"]);
  assert.equal(ghFake.calls.length, 1);

  // 検索に出ていれば聞かない・続きの頁では足さない
  ghFake.calls.length = 0;
  ghFake.graphql = () => searchAnswer([node(4), node(5)]);
  assert.deepEqual(numbers((await call("GET", `${base}/find?kind=issue&q=5`)).body), ["issue:4", "issue:5"]);
  assert.deepEqual(numbers((await call("GET", `${base}/find?kind=issue&q=9&cursor=CUR`)).body), ["issue:4", "issue:5"]);
  assert.equal(ghFake.calls.length, 2);
});

test("⌘K の PR・Issue: 番号で引く（覚えたものは聞かない。なければまとめて聞き、断られたら 1 つずつ。聞けなければ覚えたものだけ・種類が違えば返さない）", async () => {
  const { call, project, ghFake } = setup({ features: ["github"] });
  const base = `/api/projects/${project.id}/github`;
  ghFake.graphql = () => searchAnswer([node(1)]);
  await call("GET", `${base}/items?kind=issue`);

  ghFake.calls.length = 0;
  ghFake.graphql = (query) => {
    assert.match(query, /n7: issueOrPullRequest\(number: 7\)/);
    assert.match(query, /n9: issueOrPullRequest\(number: 9\)/);
    assert.doesNotMatch(query, /number: 1\)/);
    return { repository: { n7: node(7, "PullRequest"), n9: null } };
  };
  const looked = await call("GET", `${base}/lookup?refs=issue:1,pr:7,issue:9`);
  assert.deepEqual(numbers(looked.body), ["issue:1", "pr:7"]);
  assert.equal(ghFake.calls.filter((c) => c.kind === "graphql").length, 1);
  assert.deepEqual(ghFake.calls[0]?.vars, { owner: "o", name: "r" });

  // 2 回目は覚えたものから（聞かない）。種類が違う番号（7 は PR）は返さない
  ghFake.calls.length = 0;
  assert.deepEqual(numbers((await call("GET", `${base}/lookup?refs=pr:7,issue:7`)).body), ["pr:7"]);
  assert.equal(ghFake.calls.filter((c) => c.kind === "graphql").length, 1);

  // まとめて聞いて断られたら（消された番号がある）、1 つずつ聞き直す
  ghFake.calls.length = 0;
  ghFake.graphql = (query) => {
    if (query.includes("n5:") && query.includes("n6:")) throw new Error("Could not resolve to an issue or pull request with the number of 6.");
    if (query.includes("n6:")) throw new Error("Could not resolve to an issue or pull request with the number of 6.");
    return { repository: { n5: node(5) } };
  };
  assert.deepEqual(numbers((await call("GET", `${base}/lookup?refs=issue:5,issue:6`)).body), ["issue:5"]);
  assert.equal(ghFake.calls.filter((c) => c.kind === "graphql").length, 3);

  // ネットがない: 覚えたものだけ
  ghFake.graphql = () => {
    throw new Error("error connecting to api.github.com");
  };
  assert.deepEqual(numbers((await call("GET", `${base}/lookup?refs=issue:1,issue:40`)).body), ["issue:1"]);

  assert.equal((await call("GET", `${base}/lookup?refs=pr:a`)).status, 400);
  assert.equal((await call("GET", `${base}/lookup?refs=discussion:1`)).status, 400);
});

test("⌘K の PR・Issue・CI: GitHub の remote がなければ、覚えたもの・引いたものは空（探すのは 400）", async () => {
  const { call, project, ghFake } = setup({ features: ["github"] });
  ghFake.target = null;
  assert.deepEqual((await call("GET", `/api/projects/${project.id}/github/seen`)).body, { repo: null, items: [] } satisfies GitHubSeenItems);
  assert.deepEqual((await call("GET", `/api/projects/${project.id}/github/lookup?refs=pr:1`)).body, { items: [] } satisfies GitHubItemList);
  assert.equal((await call("GET", `/api/projects/${project.id}/github/find?kind=pr&q=a`)).status, 400);
  assert.deepEqual((await call("GET", `/api/projects/${project.id}/ci/seen`)).body, { repo: null, runs: [] } satisfies CiSeenRuns);
  assert.deepEqual((await call("GET", `/api/projects/${project.id}/ci/lookup?ids=1`)).body, { runs: [] } satisfies CiRunSet);
  assert.equal(ghFake.calls.length, 0);
});

const NOW = new Date().toISOString();
const rawRun = (id: number) => ({ id, name: "CI", run_number: id, run_attempt: 1, display_title: `run ${id}`, head_branch: "main", head_sha: `sha${id}`, event: "push", status: "completed", conclusion: "success", html_url: `https://github.com/o/r/actions/runs/${id}`, pull_requests: [], created_at: NOW, updated_at: NOW });
const runIds = (body: unknown) => (body as CiRunSet | CiRunPage | CiSeenRuns).runs.map((r) => r.id);

test("⌘K の CI の実行: 頁で読んで覚え（GitHub に聞かずに返す）、ID で引く（覚えたものは聞かない。ない実行は返さない）。頁は上限まで", async () => {
  const { call, project, ghFake } = setup({ features: ["github"] });
  const base = `/api/projects/${project.id}/ci`;
  ghFake.rest = (p) => {
    if (p === "repos/o/r/actions/runs?per_page=100&page=2") return { status: 200, etag: null, body: { total_count: 250, workflow_runs: [rawRun(150), rawRun(149)] } };
    const one = /^repos\/o\/r\/actions\/runs\/(\d+)$/.exec(p);
    if (one && one[1] === "42") return { status: 200, etag: null, body: rawRun(42) };
    return { status: 404, etag: null, body: null };
  };
  assert.deepEqual((await call("GET", `${base}/seen`)).body, { repo: "o/r", runs: [] } satisfies CiSeenRuns);

  const page = (await call("GET", `${base}/pages?page=2`)).body as CiRunPage;
  assert.deepEqual([runIds(page), page.page, page.total], [[150, 149], 2, 250]);
  ghFake.calls.length = 0;
  assert.deepEqual(runIds((await call("GET", `${base}/seen`)).body), [149, 150]);
  assert.equal(ghFake.calls.length, 0);

  const looked = await call("GET", `${base}/lookup?ids=150,42,7`);
  assert.deepEqual(runIds(looked.body), [150, 42]);
  assert.deepEqual(
    ghFake.calls.map((c) => c.detail).sort(),
    ["repos/o/r/actions/runs/42", "repos/o/r/actions/runs/7"],
  );

  assert.equal((await call("GET", `${base}/pages?page=11`)).status, 400);
  assert.equal((await call("GET", `${base}/pages?page=0`)).status, 400);
  assert.equal((await call("GET", `${base}/lookup?ids=a`)).status, 400);
});
