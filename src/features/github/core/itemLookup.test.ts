// リポジトリと番号で PR・Issue の要約を引く（GitHub に聞く関数は偽物。ホストごとに 1 回・一部だけの答え・聞けないとき・アカウント）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitHubItemSummary, GitHubNumberRef } from "@shared/github/types";
import { Invalid } from "@/foundation/core/errors";
import { currentGitHubAccount } from "./account";
import { GitHubPartialAnswer, GitHubUnreachable, type GitHubApi, type GraphqlVars } from "./ghApi";
import { lookupGitHubItems } from "./itemLookup";

/** graphql だけ答える偽物（聞いたホスト・アカウント・変数・頼みの文を覚える） */
function fakeApis(answer: (host: string) => unknown) {
  const asked: { host: string; account: string | null; vars: GraphqlVars; query: string }[] = [];
  const unused = () => Promise.reject(new Error("使わない"));
  const apiOf = (_repo: string | null, host: string): GitHubApi => ({
    async graphql<T>(query: string, vars: GraphqlVars) {
      asked.push({ host, account: currentGitHubAccount(), vars, query });
      return answer(host) as T;
    },
    rest: unused,
    restPages: unused,
    send: unused,
    cli: unused,
  });
  return { apiOf, asked };
}

const pr = (number: number, extra: Record<string, unknown> = {}) => ({
  __typename: "PullRequest",
  number,
  title: `PR ${number}`,
  state: "OPEN",
  url: `https://github.com/o/r/pull/${number}`,
  isDraft: false,
  headRefName: "feat/x",
  baseRefName: "main",
  headRepositoryOwner: { login: "o" },
  reviewDecision: null,
  mergeable: "MERGEABLE",
  mergedAt: null,
  latestOpinionatedReviews: { nodes: [] },
  commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
  ...extra,
});
const issue = (number: number, extra: Record<string, unknown> = {}) => ({ __typename: "Issue", number, title: `Issue ${number}`, state: "CLOSED", url: `https://github.com/o/r/issues/${number}`, stateReason: "NOT_PLANNED", ...extra });
const ref = (repo: string, number: number, host = "github.com"): GitHubNumberRef => ({ host, repo, number });
const prSummary = (number: number, extra: Partial<GitHubItemSummary> = {}): GitHubItemSummary => ({
  kind: "pr",
  number,
  title: `PR ${number}`,
  state: "open",
  state_reason: null,
  url: `https://github.com/o/r/pull/${number}`,
  is_draft: false,
  review_decision: null,
  checks: null,
  head_ref: "feat/x",
  base_ref: "main",
  head_owner: "o",
  merge_conflict: false,
  approvals: 0,
  merged_at: null,
  ...extra,
});

test("同じホストは 1 回にまとめ（リポジトリは大文字・小文字を区別せず、番号も重ねない）、並びは refs の順。選んだアカウントの中で聞く", async () => {
  const { apiOf, asked } = fakeApis(() => ({
    r0: { n2: issue(2), n1: pr(1) },
    r1: { n7: pr(7, { isDraft: true, headRepositoryOwner: { login: "fork" } }), n8: issue(8, { state: "OPEN", stateReason: "REOPENED" }) },
  }));
  const got = await lookupGitHubItems("work", [ref("o/r", 2), ref("x/y", 7), ref("O/R", 1), ref("o/r", 2), ref("x/y", 8)], apiOf);

  assert.equal(asked.length, 1);
  assert.deepEqual(asked.map((a) => [a.host, a.account, a.vars]), [["github.com", "work", { owner0: "o", name0: "r", owner1: "x", name1: "y" }]]);
  const query = asked.map((a) => a.query).join("");
  assert.match(query, /r0: repository\(owner: \$owner0, name: \$name0\)/);
  assert.equal(query.match(/n2: issueOrPullRequest\(number: 2\)/g)?.length, 1);

  const closedIssue = { kind: "issue", number: 2, title: "Issue 2", state: "closed", state_reason: "not_planned", url: "https://github.com/o/r/issues/2", is_draft: false, review_decision: null, checks: null, head_ref: null, base_ref: null, head_owner: null, merge_conflict: null, approvals: null, merged_at: null } satisfies GitHubItemSummary;
  assert.deepEqual(got, [
    { status: "found", item: closedIssue },
    { status: "found", item: prSummary(7, { is_draft: true, head_owner: "fork" }) },
    { status: "found", item: prSummary(1) },
    { status: "found", item: closedIssue },
    // 開き直した issue の閉じ方は残さない
    { status: "found", item: { ...closedIssue, number: 8, title: "Issue 8", state: "open", state_reason: null, url: "https://github.com/o/r/issues/8" } },
  ]);
});

test("一部だけの答え: ないリポジトリ・番号は missing、ほかは found（1 件がないだけで全部を失敗にしない）", async () => {
  const { apiOf } = fakeApis(() => {
    throw new GitHubPartialAnswer("GitHub に聞けませんでした: Could not resolve to an issue or pull request with the number of 9.", { r0: { n1: pr(1), n9: null }, r1: null });
  });
  const got = await lookupGitHubItems(null, [ref("o/r", 1), ref("o/r", 9), ref("gone/x", 3)], apiOf);
  assert.deepEqual(got, [{ status: "found", item: prSummary(1) }, { status: "missing" }, { status: "missing" }]);
});

test("聞けなければ、そのホストの分は failed と理由（ほかのホストはそのまま）。つながらなかったときだけ unreachable。失敗は投げない。何もなければ聞かない", async () => {
  const offline = "GitHub につながりませんでした。ネットワークを確かめてください";
  const limited = "GitHub の使用量の上限に達したか、権限がありません。しばらくしてから取り直してください";
  const { apiOf, asked } = fakeApis((host) => {
    if (host === "github.com") throw new GitHubUnreachable(offline);
    if (host === "limited.ghe.com") throw new Invalid(limited);
    return { r0: { n5: pr(5) } };
  });
  const got = await lookupGitHubItems(null, [ref("o/r", 1), ref("e/x", 5, "example.ghe.com"), ref("o/r", 2), ref("l/x", 3, "limited.ghe.com")], apiOf);
  assert.deepEqual(got, [
    { status: "failed", reason: offline, unreachable: true },
    { status: "found", item: prSummary(5) },
    { status: "failed", reason: offline, unreachable: true },
    { status: "failed", reason: limited, unreachable: false },
  ]);
  assert.deepEqual(asked.map((a) => [a.host, a.account]).sort(), [["example.ghe.com", null], ["github.com", null], ["limited.ghe.com", null]]);

  // GitHub に聞く関数を作るところで失敗しても投げない
  const broken = () => {
    throw new Error("壊れた");
  };
  assert.deepEqual(await lookupGitHubItems(null, [ref("o/r", 1)], broken), [{ status: "failed", reason: "壊れた", unreachable: false }]);

  asked.length = 0;
  assert.deepEqual(await lookupGitHubItems(null, [], apiOf), []);
  assert.equal(asked.length, 0);
});
