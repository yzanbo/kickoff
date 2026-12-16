// gh api を呼ぶ関数（偽の gh で、答えの形と一部だけの答えの扱いを確かめる）
import assert from "node:assert/strict";
import { test } from "vitest";
import { Invalid } from "@/foundation/core/errors";
import { GitHubPartialAnswer, GitHubUnreachable, ghApi, partialGraphqlData } from "./ghApi";
import { fakeGh } from "./testing/fakeGh";

test("続きのページ: 答えが配列でなければ（エラーの本文など）分かる文の Invalid で止める", async () => {
  fakeGh([['"api repos/o/r/pulls/1/files"*', '{"message":"Not Found"}']]);
  await assert.rejects(ghApi("o/r").restPages("repos/o/r/pulls/1/files", 3), (e: unknown) => e instanceof Invalid && /一覧ではありません/.test(e.message));
});

test("続きのページ: 100 件に満たないページで終わる", async () => {
  const calls = fakeGh([['"api repos/o/r/pulls/1/files"*', "[1,2]"]]);
  assert.deepEqual(await ghApi("o/r").restPages("repos/o/r/pulls/1/files", 3), { items: [1, 2], truncated: false });
  assert.deepEqual(calls(), ["api repos/o/r/pulls/1/files?per_page=100&page=1"]);
});

test("graphql: 一部だけの答え（終了コード 1 でも本文に data がある）は GitHubPartialAnswer で答えた分を渡す", async () => {
  const answer = '{"data":{"r0":{"n1":null}},"errors":[{"type":"NOT_FOUND","path":["r0","n1"]}]}';
  fakeGh([['"api graphql"*', answer, { code: 1, stderr: "gh: Could not resolve to an issue or pull request with the number of 1." }]]);
  const partial = await ghApi(null).graphql("query { x }", {}).catch((e: unknown) => e);
  assert.ok(partial instanceof GitHubPartialAnswer);
  assert.deepEqual(partial.data, { r0: { n1: null } });
});

test("graphql: 本文のない失敗のうち、つながらないものは GitHubUnreachable（一部だけの答えにしない）。答えのあった失敗はただの Invalid", async () => {
  fakeGh([['"api graphql"*', "", { code: 1, stderr: "error connecting to api.github.com" }]]);
  const failed = await ghApi(null).graphql("query { x }", {}).catch((e: unknown) => e);
  assert.ok(failed instanceof GitHubUnreachable && !(failed instanceof GitHubPartialAnswer));
  assert.match(failed.message, /^GitHub につながりませんでした/);

  fakeGh([['"api graphql"*', "", { code: 1, stderr: "gh: HTTP 502: Bad Gateway (https://api.github.com/graphql)" }]]);
  const bad = await ghApi(null).graphql("query { x }", {}).catch((e: unknown) => e);
  assert.ok(bad instanceof Invalid && !(bad instanceof GitHubUnreachable) && !(bad instanceof GitHubPartialAnswer));
});

test("partialGraphqlData: data が物のときだけ読む（data のない失敗・null・配列・JSON でないものは null）", () => {
  assert.deepEqual(partialGraphqlData('{"data":{"r0":null},"errors":[]}'), { r0: null });
  assert.equal(partialGraphqlData('{"errors":[{"type":"RATE_LIMITED"}]}'), null);
  assert.equal(partialGraphqlData('{"data":null}'), null);
  assert.equal(partialGraphqlData('{"data":[1]}'), null);
  assert.equal(partialGraphqlData(""), null);
});
