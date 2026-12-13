import assert from "node:assert/strict";
import { test } from "vitest";
import type { CiRun } from "@shared/github/ciTypes";
import type { GitHubItem } from "@shared/github/types";
import { makePullDetail } from "@shared/github/testing";
import {
  ciPalettePage,
  ciRest,
  ciRunIdOfRecent,
  ciRunRecentRef,
  ciRunText,
  githubItemOfRecent,
  githubItemRecentRef,
  githubItemText,
  runsToMatch,
  searchRest,
} from "./githubPaletteModel";

const item = (patch: Partial<GitHubItem> = {}): GitHubItem => ({ ...makePullDetail().item, ...patch });

const run = (patch: Partial<CiRun> = {}): CiRun => ({
  id: 9,
  workflow: "CI",
  number: 12,
  attempt: 1,
  title: "テストを足す",
  branch: "fix-z",
  event: "push",
  sha: "abcdef1234567",
  state: "failure",
  url: "https://github.com/o/r/actions/runs/9",
  pulls: [],
  actor: "me",
  created_at: "2026-11-13T00:00:00Z",
  updated_at: "2026-11-13T00:01:00Z",
  ...patch,
});

test("最近開いたもの: issue・PR は種類と番号、CI の実行は ID で指し（プロジェクトは自分の欄）、読み戻す（読めなければ null）", () => {
  const pr = githubItemRecentRef(3, { kind: "pr", number: 12 });
  assert.deepEqual(pr, { kind: "githubItem", id: "pr:12", projectId: 3, worktree: null });
  assert.deepEqual(githubItemOfRecent(pr), { kind: "pr", number: 12 });
  assert.deepEqual(githubItemOfRecent(githubItemRecentRef(3, { kind: "issue", number: 5 })), { kind: "issue", number: 5 });
  assert.equal(githubItemOfRecent({ id: "discussion:5" }), null);
  assert.equal(githubItemOfRecent({ id: "3:pr:5" }), null);

  const ci = ciRunRecentRef(3, 43377548818);
  assert.deepEqual(ci, { kind: "ciRun", id: "43377548818", projectId: 3, worktree: null });
  assert.equal(ciRunIdOfRecent(ci), 43377548818);
  assert.equal(ciRunIdOfRecent({ id: "x" }), null);
  assert.equal(ciRunIdOfRecent({ id: "3:43377548818" }), null);
});

test("行の文: issue・PR は題を名前に #番号をほかの言い方に（PR は右にブランチも）、CI の実行は題を名前に「ワークフロー #回」と #回をほかの言い方に", () => {
  assert.deepEqual(githubItemText(item({ labels: [{ name: "bug", color: "red" }] })), { text: "直す", aliases: ["#5"], hint: "#5 · fix", extras: ["me", "bug"] });
  assert.deepEqual(githubItemText(item({ kind: "issue", head_ref: null, author: null })), { text: "直す", aliases: ["#5"], hint: "#5", extras: [] });
  assert.deepEqual(ciRunText(run()), { text: "テストを足す", aliases: ["CI #12", "#12"], hint: "CI #12 · fix-z", extras: ["me", "push", "abcdef1"] });
  assert.deepEqual(ciRunText(run({ branch: null, actor: null })), { text: "テストを足す", aliases: ["CI #12", "#12"], hint: "CI #12", extras: ["push", "abcdef1"] });
});

test("照合する実行: 読んだ頁を先に、最後に読んだもののうち頁にないものを後ろに（同じ実行は頁のほう）", () => {
  assert.deepEqual(
    runsToMatch([run({ id: 3, title: "新" }), run({ id: 2 })], [run({ id: 3, title: "古" }), run({ id: 1 })]).map((r) => [r.id, r.title]),
    [
      [3, "新"],
      [2, "テストを足す"],
      [1, "テストを足す"],
    ],
  );
});

test("GitHub の検索の続き: 1,000 件までの残りを数え、続きがなければ省く。1,000 件を超える検索は、読み終えたら上限で止まったと出す", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => item({ number: i + 1 }));
  assert.deepEqual(searchRest({ total: 120, cursor: "c", items: items(50) }), { unread: 70, limited: false });
  assert.deepEqual(searchRest({ total: 40, cursor: null, items: items(40) }), { limited: false });
  assert.deepEqual(searchRest({ total: 5000, cursor: "c", items: items(50) }), { unread: 950, limited: false });
  assert.deepEqual(searchRest({ total: 5000, cursor: "c", items: items(1000) }), { limited: true });
  assert.deepEqual(searchRest({ total: 5000, cursor: null, items: items(1000) }), { limited: true });
  // 前に読んだものから当たった行は、続きの頁にも出てくることが多いので残りから引く（上限より多い残りを出さない）
  assert.deepEqual(searchRest({ total: 5000, cursor: "c", items: items(100) }, 24), { unread: 876, limited: false });
  assert.deepEqual(searchRest({ total: 120, cursor: "c", items: items(100) }, 30), { unread: 0, limited: false });
});

test("CI の実行の頁: 上限の頁まで次の頁の番号を cursor にし、当たる行がそろったら数の分からない続きを出す。上限で止まったらそう出す", () => {
  const page = (n: number, total: number) => ciPalettePage({ runs: [run()], page: n, total, fetched_at: "2026-11-13T00:00:00Z" });
  assert.deepEqual(page(1, 250), { items: [run()], cursor: "2", total: 250 });
  assert.equal(page(3, 250).cursor, null);
  assert.equal(page(2, 200).cursor, null);
  assert.equal(page(10, 5000).cursor, null);

  assert.deepEqual(ciRest(page(1, 250), 3, 3), { unread: null, limited: false });
  assert.deepEqual(ciRest(page(1, 250), 2, 3), { limited: false });
  assert.deepEqual(ciRest(page(3, 250), 0, 3), { limited: false });
  assert.deepEqual(ciRest(page(10, 5000), 0, 3), { limited: true });
});
