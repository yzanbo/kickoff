import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskStep } from "./testing";
import { countSteps, isGoalStep, progressCounts, progressKindOf, progressRatioOf, stepRounds, stepsIn } from "./steps";

const checked = "2026-12-01T00:00:00Z";
const steps = [
  makeTaskStep(1, "1 回目の実行", { checked_at: checked, checked_by: "ai" }),
  makeTaskStep(2, "1 回目のレビュー", { kind: "review", checked_at: checked, checked_by: "ai" }),
  makeTaskStep(3, "2 回目の実行 a", { round: 2, checked_at: checked, checked_by: "user" }),
  makeTaskStep(4, "2 回目の実行 b", { round: 2 }),
  makeTaskStep(5, "2 回目のレビュー", { round: 2, kind: "review" }),
];

test("進みに数えるのはいまの回だけで、実装後レビュー中はレビューのリスト・ほかの状態は実行のリスト", () => {
  assert.equal(progressKindOf("impl_reviewing"), "review");
  for (const state of ["spec_writing", "impl_waiting", "implementing", "impl_review_waiting", "impl_review_checking", "impl_review_fixed", "done", "cancelled"] as const) assert.equal(progressKindOf(state), "run");
  assert.deepEqual(progressCounts(steps, 2, "implementing"), { checked: 1, total: 2 });
  assert.deepEqual(progressCounts(steps, 2, "impl_reviewing"), { checked: 0, total: 1 });
  // 新しい回はステップがないので、前の回がいくら進んでいても 0
  assert.deepEqual(progressCounts(steps, 3, "spec_writing"), { checked: 0, total: 0 });
  assert.deepEqual(countSteps(stepsIn(steps, 1, "run")), { checked: 1, total: 1 });
});

test("進みのバー: 実装中・実装後レビュー中・実装後レビュー修正中で数えるステップがあるときだけ、チェックした数の割合", () => {
  assert.equal(progressRatioOf("implementing", 5, 12), 5 / 12);
  assert.equal(progressRatioOf("impl_reviewing", 3, 3), 1);
  assert.equal(progressRatioOf("impl_review_fixing", 1, 2), 1 / 2);
  assert.equal(progressRatioOf("implementing", 0, 0), null);
  for (const state of ["spec_writing", "impl_waiting", "impl_review_waiting", "impl_review_checking", "impl_review_fixed", "done", "cancelled"] as const) assert.equal(progressRatioOf(state, 1, 2), null);
});

test("回ごとのまとまり: 古い回から並べ、いまの回はステップがなくても入れる", () => {
  assert.deepEqual(
    stepRounds(steps, 3).map((r) => [r.round, r.run.map((s) => s.id), r.review.map((s) => s.id)]),
    [
      [1, [1], [2]],
      [2, [3, 4], [5]],
      [3, [], []],
    ],
  );
  // 回が 1 つなら 1 つだけ（画面は回の見出しを出さない）
  assert.equal(stepRounds([makeTaskStep(1, "a")], 1).length, 1);
  assert.equal(stepRounds([], 1).length, 1);
});

test("完了条件の行: 実行のリストの最後の行だけ（レビューのリストにはない）", () => {
  assert.deepEqual([0, 1, 2].map((i) => isGoalStep("run", i, 3)), [false, false, true]);
  assert.deepEqual([0, 1, 2].map((i) => isGoalStep("review", i, 3)), [false, false, false]);
});
