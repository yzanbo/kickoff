import { test } from "vitest";
import assert from "node:assert/strict";
import { allGitHubSections, allGitHubSelectedText, isSelectedItem, isSelectedRun, mineFailureText, parseAllGitHubSelected, type AllGitHubSelection } from "./allGitHubModel";

const projects = [
  { id: 3, name: "アプリ" },
  { id: 1, name: "メモ帳" },
];

test("allGitHubSections: issue・PR はいちばん上に「自分に関わるもの」（開く）、その下にプロジェクトを渡した順で（閉じる）", () => {
  assert.deepEqual(
    allGitHubSections("pr", projects).map((s) => [s.foldKey, s.projectId, s.title, s.defaultOpen]),
    [
      ["mine", null, "自分に関わるもの", true],
      ["p3", 3, "アプリ", false],
      ["p1", 1, "メモ帳", false],
    ],
  );
  assert.equal(allGitHubSections("issue", [])[0].foldKey, "mine");
});

test("allGitHubSections: CI はいちばん上に「失敗している実行」（開く。開閉の覚えは別のキー）、プロジェクトの欄の開閉の覚えは issue・PR と同じキー", () => {
  assert.deepEqual(
    allGitHubSections("ci", projects).map((s) => [s.foldKey, s.projectId, s.title, s.defaultOpen]),
    [
      ["failing", null, "失敗している実行", true],
      ["p3", 3, "アプリ", false],
      ["p1", 1, "メモ帳", false],
    ],
  );
});

test("parseAllGitHubSelected・allGitHubSelectedText: 種類ごとの開いているものを行き来する（形が違えば null）", () => {
  const cases: [AllGitHubSelection, string][] = [
    [{ kind: "issue", projectId: 3, number: 12 }, "3:12"],
    [{ kind: "pr", projectId: 1, number: 5 }, "1:5"],
    [{ kind: "ci", projectId: 3, runId: 4337, jobId: null }, "3:4337"],
    [{ kind: "ci", projectId: 3, runId: 4337, jobId: 99 }, "3:4337:99"],
  ];
  for (const [selection, text] of cases) {
    assert.equal(allGitHubSelectedText(selection), text);
    assert.deepEqual(parseAllGitHubSelected(selection.kind, text), selection);
  }
  assert.equal(parseAllGitHubSelected("pr", ""), null);
  assert.equal(parseAllGitHubSelected("pr", "pr:5"), null);
  // issue・PR にジョブはない
  assert.equal(parseAllGitHubSelected("issue", "3:12:1"), null);
});

test("isSelectedItem・isSelectedRun: プロジェクト・種類・番号（実行）がそろうときだけ", () => {
  const pr: AllGitHubSelection = { kind: "pr", projectId: 3, number: 5 };
  assert.equal(isSelectedItem(pr, 3, "pr", 5), true);
  assert.equal(isSelectedItem(pr, 1, "pr", 5), false);
  assert.equal(isSelectedItem(pr, 3, "issue", 5), false);
  assert.equal(isSelectedItem(null, 3, "pr", 5), false);
  const run: AllGitHubSelection = { kind: "ci", projectId: 3, runId: 9, jobId: 1 };
  assert.equal(isSelectedRun(run, 3, 9), true);
  assert.equal(isSelectedRun(run, 3, 8), false);
  assert.equal(isSelectedRun(pr, 3, 5), false);
  assert.equal(isSelectedItem(run, 3, "pr", 9), false);
});

test("mineFailureText: 聞けなかったプロジェクトの名前を添える（分からない名前は省く）", () => {
  const names = new Map([
    [3, "アプリ"],
    [1, "メモ帳"],
  ]);
  assert.equal(mineFailureText({ project_ids: [3, 1], message: "ログインしていません" }, names), "アプリ・メモ帳: ログインしていません");
  assert.equal(mineFailureText({ project_ids: [9], message: "ログインしていません" }, names), "ログインしていません");
});
