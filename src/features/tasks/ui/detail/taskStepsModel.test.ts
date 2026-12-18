import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskDetail, makeTaskStep, makeTaskStepList, makeTaskSummary } from "@shared/tasks/testing";
import { editedStepText, moveGoalTo, reorderInList, stepDisplayOf, stepEditorRows, stepsViewOf } from "./taskStepsModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

test("リストは作った順に並べ、いまのリスト（いちばん新しく作ったもの）だけを開く。見出しは名前と進み、直しは指摘の数も", () => {
  const view = stepsViewOf(
    makeTaskDetail(1, {
      task: makeTaskSummary(1, { state: "impl_review_fixing" }),
      step_lists: [makeTaskStepList(1, { confirmed_at: "2026-12-01T00:00:00Z" }), makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 3 })],
      steps: [
        makeTaskStep(1, "a", { list_id: 1, ...checked }),
        makeTaskStep(2, "b", { list_id: 1, is_goal: true, ...checked }),
        makeTaskStep(3, "直す", { list_id: 2, ...checked }),
        makeTaskStep(4, "確かめる", { list_id: 2, is_goal: true }),
        makeTaskStep(5, "見る", { kind: "review" }),
      ],
    }),
  );
  assert.deepEqual(
    view.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.hasGoal, l.steps.map((s) => s.id)]),
    [
      ["list-1", "実装 1　2/2", false, false, "list:1", true, [1, 2]],
      ["list-2", "直し 1（指摘 3 件）　1/2", true, true, "list:2", true, [3, 4]],
      ["review-1", "レビューの観点　0/1", false, true, "review", false, [5]],
    ],
  );
  // 欄の見出しの進みは、いまのリストの数
  assert.deepEqual(view.progress, { checked: 1, total: 2 });
});

test("まだリストがなければ、足すと「実装 1」ができる空のリストを開いて出す。いまの回のレビューの観点は空でも出す", () => {
  const view = stepsViewOf(makeTaskDetail(1));
  assert.deepEqual(
    view.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.steps.length]),
    [
      ["new", "実装 1", true, true, "current", 0],
      ["review-1", "レビューの観点", false, true, "review", 0],
    ],
  );
  assert.deepEqual(view.progress, { checked: 0, total: 0 });
  // 空のリストの説明は、完了条件を位置で言わない
  assert.ok(view.lists.every((l) => !/最後|いちばん下/.test(l.texts.empty)));
});

test("レビューの観点は回ごとに並べ、前の回は観点があるときだけ閉じて出す。実装後レビュー中の進みはいまの回の観点", () => {
  const view = stepsViewOf(
    makeTaskDetail(1, {
      task: makeTaskSummary(1, { state: "impl_reviewing", round: 3 }),
      step_lists: [makeTaskStepList(1)],
      steps: [makeTaskStep(1, "a", { list_id: 1 }), makeTaskStep(2, "見る", { kind: "review", ...checked }), makeTaskStep(3, "観る", { kind: "review", round: 3 })],
    }),
  );
  assert.deepEqual(
    view.lists.map((l) => [l.key, l.head, l.defaultOpen]),
    [
      ["list-1", "実装 1　0/1", true],
      ["review-1", "レビューの観点（1 回目）　1/1", false],
      ["review-3", "レビューの観点（3 回目）　0/1", true],
    ],
  );
  assert.deepEqual(view.progress, { checked: 0, total: 1 });
});

test("完了条件にする: 同じリストの前の印を外してその行へ移し、ほかのリストの印は変えない", () => {
  const steps = [
    makeTaskStep(1, "a", { list_id: 1 }),
    makeTaskStep(2, "b", { list_id: 1, is_goal: true }),
    makeTaskStep(3, "c", { list_id: 2, is_goal: true }),
    makeTaskStep(4, "見る", { kind: "review" }),
  ];
  assert.deepEqual(
    moveGoalTo(steps, steps[0]!).map((s) => [s.id, s.is_goal]),
    [
      [1, true],
      [2, false],
      [3, true],
      [4, false],
    ],
  );
});

test("stepDisplayOf: 1 行ステップはチェック済みのみ詳細あり、複数行ステップは先頭行をタイトル・残りを詳細にする", () => {
  assert.deepEqual(stepDisplayOf(makeTaskStep(1, "1 行だけ")), { title: "1 行だけ", body: null, hasDetails: false });
  assert.deepEqual(stepDisplayOf(makeTaskStep(2, "1 行チェック済み", checked)), { title: "1 行チェック済み", body: null, hasDetails: true });
  assert.deepEqual(stepDisplayOf(makeTaskStep(3, "先頭行\n2 行目\n3 行目")), { title: "先頭行", body: "2 行目\n3 行目", hasDetails: true });
});

test("1 つのリストの並べ替えは、ほかのリストのステップの場所を変えない", () => {
  const steps = [makeTaskStep(1, "見る", { kind: "review" }), makeTaskStep(2, "a"), makeTaskStep(3, "観る", { kind: "review" }), makeTaskStep(4, "b")];
  assert.deepEqual(
    reorderInList(steps, [4, 2]).map((s) => s.id),
    [1, 4, 3, 2],
  );
  assert.deepEqual(
    reorderInList(steps, [3, 1]).map((s) => s.id),
    [3, 2, 1, 4],
  );
});

test("stepEditorRows: 1 行は 1・複数行は改行に応じて増え上限 6 行に丸める", () => {
  assert.equal(stepEditorRows("1 行だけ"), 1);
  assert.equal(stepEditorRows("1 行目\n2 行目\n3 行目"), 3);
  assert.equal(stepEditorRows("a\r\nb\r\nc\r\nd"), 4);
  assert.equal(stepEditorRows("1\n2\n3\n4\n5\n6\n7\n8"), 6);
});

test("editedStepText: 空・未変更は null、複数行の改行と詳細は保って前後空白だけ除く", () => {
  assert.equal(editedStepText("   \n  ", "元"), null);
  assert.equal(editedStepText(" 元の文 ", "元の文"), null);
  assert.equal(editedStepText("1 行目\r\n  詳細\r\n", "1 行目\n  詳細"), null);
  assert.equal(editedStepText("  1 行目\r\n  詳細を追加\n  3 行目  \n", "1 行目"), "1 行目\n  詳細を追加\n  3 行目");
});
