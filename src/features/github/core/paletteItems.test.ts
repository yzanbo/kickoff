// AI の画面を開くツールが「GitHub」の PR・Issue と「CI」の実行を指す値の読み方
import assert from "node:assert/strict";
import { test } from "vitest";
import { ciRunIdIn, githubRefIn } from "./paletteItems";

test("githubRefIn: 番号・#番号・種類の付いた番号・GitHub の URL を読む（種類を省けば null = どちらでも）", () => {
  assert.deepEqual(githubRefIn("12"), { kind: null, number: 12 });
  assert.deepEqual(githubRefIn(" #12 "), { kind: null, number: 12 });
  assert.deepEqual(githubRefIn("PR #12"), { kind: "pr", number: 12 });
  assert.deepEqual(githubRefIn("pull request 12"), { kind: "pr", number: 12 });
  assert.deepEqual(githubRefIn("issue 34"), { kind: "issue", number: 34 });
  assert.deepEqual(githubRefIn("https://github.com/o/r/pull/56/files"), { kind: "pr", number: 56 });
  assert.deepEqual(githubRefIn("https://github.com/o/r/issues/78#issuecomment-1"), { kind: "issue", number: 78 });
  for (const bad of ["", "abc", "pr", "12a"]) assert.equal(githubRefIn(bad), null);
});

test("ciRunIdIn: 実行の ID の数字か、実行の URL の …/actions/runs/<ID> を読む", () => {
  assert.equal(ciRunIdIn("1234567890"), 1234567890);
  assert.equal(ciRunIdIn("https://github.com/o/r/actions/runs/987/job/1"), 987);
  for (const bad of ["", "#482", "run 12", "https://github.com/o/r/pull/1"]) assert.equal(ciRunIdIn(bad), null);
});
