import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskDetail, makeTaskStep, makeTaskStepList, makeTaskSummary } from "@shared/tasks/testing";
import { editedStepText, moveGoalTo, reorderInList, stepDisplayOf, stepEditorRows, stepsViewOf } from "./taskStepsModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

test("リストは作った順に並べ、いまのリスト（最後に使い始めたもの）だけを開く。見出しは名前と進み、修正は指摘の数も", () => {
  const view = stepsViewOf(
    makeTaskDetail(1, {
      task: makeTaskSummary(1, { state: "impl_review_fixing" }),
      step_lists: [makeTaskStepList(1, { confirmed_at: "2026-12-01T00:00:00Z" }), makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 3 })],
      steps: [
        makeTaskStep(1, "a", { list_id: 1, ...checked }),
        makeTaskStep(2, "b", { list_id: 1, is_goal: true, ...checked }),
        makeTaskStep(3, "直す", { list_id: 2, ...checked }),
        makeTaskStep(4, "確かめる", { list_id: 2, is_goal: true }),
      ],
    }),
  );
  assert.deepEqual(
    view.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.steps.map((s) => s.id)]),
    [
      ["list-1", "実装 1　2/2", false, false, "list:1", [1, 2]],
      ["list-2", "修正 1（指摘 3 件）　1/2", true, true, "list:2", [3, 4]],
    ],
  );
  // 欄の見出しの進みは、いまのリストの数。見出しには、どのリストの進みかが分かるよう、いまのリストの名前を続ける（直す指摘の数は付けない）
  assert.deepEqual(view.progress, { checked: 1, total: 2 });
  assert.equal(view.head, "ステップ　修正 1　1/2");
});

test("まだリストがなければ、足すと「実装 1」ができる空のリストを開いて出す（レビューの観点はステップの欄に出さない）", () => {
  const view = stepsViewOf(makeTaskDetail(1));
  assert.deepEqual(
    view.lists.map((l) => [l.key, l.head, l.current, l.defaultOpen, l.target, l.steps.length]),
    [["new", "実装 1", true, true, "current", 0]],
  );
  assert.deepEqual(view.progress, { checked: 0, total: 0 });
  assert.equal(view.head, "ステップ");
  // 空のリストの説明は、完了条件を位置で言わない
  assert.ok(view.lists.every((l) => !/最後|いちばん下/.test(l.texts.empty)));
});

test("完了条件にする: 同じリストの前の印を外してその行へ移し、ほかのリストの印は変えない", () => {
  const steps = [
    makeTaskStep(1, "a", { list_id: 1 }),
    makeTaskStep(2, "b", { list_id: 1, is_goal: true }),
    makeTaskStep(3, "c", { list_id: 2, is_goal: true }),
  ];
  assert.deepEqual(
    moveGoalTo(steps, steps[0]!).map((s) => [s.id, s.is_goal]),
    [
      [1, true],
      [2, false],
      [3, true],
    ],
  );
});

test("stepDisplayOf: 1 行ステップはチェック済みのみ詳細あり、複数行ステップは先頭行をタイトル・残りを詳細にする", () => {
  assert.deepEqual(stepDisplayOf(makeTaskStep(1, "1 行だけ")), { title: "1 行だけ", body: null, hasDetails: false });
  assert.deepEqual(stepDisplayOf(makeTaskStep(2, "1 行チェック済み", checked)), { title: "1 行チェック済み", body: null, hasDetails: true });
  assert.deepEqual(stepDisplayOf(makeTaskStep(3, "先頭行\n2 行目\n3 行目")), { title: "先頭行", body: "2 行目\n3 行目", hasDetails: true });
});

test("1 つのリストの並べ替えは、ほかのリストのステップの場所を変えない", () => {
  const steps = [makeTaskStep(1, "見る", { list_id: 2 }), makeTaskStep(2, "a"), makeTaskStep(3, "観る", { list_id: 2 }), makeTaskStep(4, "b")];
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
