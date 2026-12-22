import assert from "node:assert/strict";
import { test } from "vitest";
import { ciRunTab, githubItemTab } from "./tabKinds";

test("githubItemTab: PR と Issue・プロジェクトが違えば別のタブ", () => {
  const pr = githubItemTab({ projectId: 1, itemKind: "pr", number: 97 });
  assert.notEqual(pr.key, githubItemTab({ projectId: 1, itemKind: "issue", number: 97 }).key);
  assert.notEqual(pr.key, githubItemTab({ projectId: 2, itemKind: "pr", number: 97 }).key);
  assert.equal(pr.key, githubItemTab({ projectId: 1, itemKind: "pr", number: 97 }).key);
});

test("ciRunTab: 同じ実行の別のジョブは同じタブ", () => {
  assert.equal(ciRunTab({ projectId: 1, runId: 5, jobId: 6 }).key, ciRunTab({ projectId: 1, runId: 5, jobId: 7 }).key);
  assert.notEqual(ciRunTab({ projectId: 1, runId: 5 }).key, ciRunTab({ projectId: 1, runId: 6 }).key);
});
