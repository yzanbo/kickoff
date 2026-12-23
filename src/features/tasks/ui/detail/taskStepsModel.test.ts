import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskStep } from "@shared/tasks/testing";
import { editedStepText, moveGoalTo, reorderInList, stepDisplayOf, stepEditorRows } from "./taskStepsModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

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
