import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskStep, makeTaskStepList } from "./testing";
import { countSteps, currentStepList, progressKindOf, progressRatioOf, reviewStepsIn, stepListName, stepListSummary, stepListTitle, stepsOfList } from "./steps";

const checked = "2026-12-01T00:00:00Z";
const steps = [
  makeTaskStep(1, "実装 1 の行", { list_id: 1, checked_at: checked, checked_by: "ai" }),
  makeTaskStep(2, "1 回目のレビュー", { kind: "review", checked_at: checked, checked_by: "ai" }),
  makeTaskStep(3, "直し 1 の行 a", { list_id: 2, round: 2, checked_at: checked, checked_by: "user" }),
  makeTaskStep(4, "直し 1 の行 b", { list_id: 2, round: 2, is_goal: true }),
  makeTaskStep(5, "2 回目のレビュー", { round: 2, kind: "review" }),
];

test("進みに数えるもの: 実装後レビュー中はレビューの観点、ほかの状態はいまのリストの行", () => {
  assert.equal(progressKindOf("impl_reviewing"), "review");
  for (const state of ["spec_writing", "impl_waiting", "implementing", "impl_review_waiting", "impl_review_checking", "impl_review_fixed", "done", "cancelled"] as const) assert.equal(progressKindOf(state), "run");
});

test("進みのバー: 実装中・実装後レビュー中・実装後レビュー修正中で数えるステップがあるときだけ、チェックした数の割合", () => {
  assert.equal(progressRatioOf("implementing", 5, 12), 5 / 12);
  assert.equal(progressRatioOf("impl_reviewing", 3, 3), 1);
  assert.equal(progressRatioOf("impl_review_fixing", 1, 2), 1 / 2);
  assert.equal(progressRatioOf("implementing", 0, 0), null);
  for (const state of ["spec_writing", "impl_waiting", "impl_review_waiting", "impl_review_checking", "impl_review_fixed", "done", "cancelled"] as const) assert.equal(progressRatioOf(state, 1, 2), null);
});

test("リストの名前: 種類と番号。直しのリストは直す指摘の数を添える（数えていなければ添えない）", () => {
  assert.equal(stepListName(makeTaskStepList(1, { number: 2 })), "実装 2");
  assert.equal(stepListTitle(makeTaskStepList(1, { number: 2 })), "実装 2");
  assert.equal(stepListTitle(makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 3 })), "直し 1（指摘 3 件）");
  assert.equal(stepListTitle(makeTaskStepList(2, { kind: "fix", number: 1 })), "直し 1");
});

test("いまのリストは、種類によらず、最後に使い始めたもの（used_at）。同じ時刻なら後に作ったもの（リストがなければ null）", () => {
  const at = (day: number) => `2026-12-0${day}T00:00:00.000Z`;
  const impl1 = makeTaskStepList(1, { created_at: at(1), used_at: at(1) });
  const fix1 = makeTaskStepList(2, { kind: "fix", number: 1, created_at: at(2), used_at: at(2) });
  assert.equal(currentStepList([impl1, fix1])?.id, 2);
  // 直しのあとに実装 1 の続きを始めると、後に作った直し 1 より実装 1 がいまのリスト
  assert.equal(currentStepList([{ ...impl1, used_at: at(3) }, fix1])?.id, 1);
  // 同じ時刻なら後に作ったもの（並びの順によらない）
  assert.equal(currentStepList([makeTaskStepList(3, { kind: "fix", number: 1 }), makeTaskStepList(1), makeTaskStepList(2, { number: 2 })])?.id, 3);
  assert.equal(currentStepList([]), null);
});

test("リストの行・回ごとのレビューの観点: 渡した並びのまま分ける", () => {
  assert.deepEqual(stepsOfList(steps, 2).map((s) => s.id), [3, 4]);
  assert.deepEqual(stepsOfList(steps, 9), []);
  assert.deepEqual(reviewStepsIn(steps, 1).map((s) => s.id), [2]);
  assert.deepEqual(reviewStepsIn(steps, 2).map((s) => s.id), [5]);
  assert.deepEqual(countSteps(stepsOfList(steps, 2)), { checked: 1, total: 2 });
});

test("リストの要約: 名前と「チェックした数/全部」。直しのリストは指摘の数も", () => {
  assert.equal(stepListSummary(makeTaskStepList(1), stepsOfList(steps, 1)), "実装 1（1/1）");
  assert.equal(stepListSummary(makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 2 }), stepsOfList(steps, 2)), "直し 1（指摘 2 件・1/2）");
  assert.equal(stepListSummary(makeTaskStepList(3, { number: 2 }), []), "実装 2（0/0）");
});
