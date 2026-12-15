import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskDetail, makeTaskStep, makeTaskSummary } from "@shared/tasks/testing";
import { editedStepText, listHeadOf, reorderInList, stepDisplayOf, stepEditorRows, stepsViewOf } from "./taskStepsModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

test("回が 1 つなら回の見出しを出さず、前の回は数を添えた見出しでたたむ", () => {
  const one = stepsViewOf(makeTaskDetail(1, { steps: [makeTaskStep(1, "a"), makeTaskStep(2, "見る", { kind: "review" })] }));
  assert.equal(one.roundHead, null);
  assert.deepEqual(one.past, []);
  assert.deepEqual([one.current.run.map((s) => s.id), one.current.review.map((s) => s.id)], [[1], [2]]);

  const steps = [makeTaskStep(1, "a", checked), makeTaskStep(2, "見る", { kind: "review", ...checked }), makeTaskStep(3, "b", { round: 2, ...checked }), makeTaskStep(4, "c", { round: 2 })];
  // 3 回目は始めたばかりで空
  const view = stepsViewOf(makeTaskDetail(1, { task: makeTaskSummary(1, { round: 3 }), steps }));
  assert.equal(view.roundHead, "3 回目");
  assert.deepEqual([view.current.round, view.current.run, view.current.review], [3, [], []]);
  assert.deepEqual(
    view.past.map((p) => p.label),
    ["1 回目（実行 1/1・レビュー 1/1）", "2 回目（実行 1/2）"],
  );
});

test("リストの見出しは種類と進み（ステップがなければ数なし）", () => {
  assert.equal(listHeadOf("run", [makeTaskStep(1, "a", checked), makeTaskStep(2, "b")]), "実装ステップ 1/2");
  assert.equal(listHeadOf("review", []), "レビューの観点");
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
