import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskStep } from "./testing";
import { countSteps, progressCounts, progressKindOf, stepRounds, stepsIn } from "./steps";

const checked = "2026-12-01T00:00:00Z";
const steps = [
  makeTaskStep(1, "1 回目の実行", { checked_at: checked, checked_by: "ai" }),
  makeTaskStep(2, "1 回目のレビュー", { kind: "review", checked_at: checked, checked_by: "ai" }),
  makeTaskStep(3, "2 回目の実行 a", { round: 2, checked_at: checked, checked_by: "user" }),
  makeTaskStep(4, "2 回目の実行 b", { round: 2 }),
  makeTaskStep(5, "2 回目のレビュー", { round: 2, kind: "review" }),
];

test("進みに数えるのはいまの回だけで、レビュー中はレビューのリスト・ほかの状態は実行のリスト", () => {
  assert.equal(progressKindOf("reviewing"), "review");
  for (const state of ["considering", "ready", "running", "review_waiting", "confirming", "done", "cancelled"] as const) assert.equal(progressKindOf(state), "run");
  assert.deepEqual(progressCounts(steps, 2, "running"), { checked: 1, total: 2 });
  assert.deepEqual(progressCounts(steps, 2, "reviewing"), { checked: 0, total: 1 });
  // 新しい回はステップがないので、前の回がいくら進んでいても 0
  assert.deepEqual(progressCounts(steps, 3, "considering"), { checked: 0, total: 0 });
  assert.deepEqual(countSteps(stepsIn(steps, 1, "run")), { checked: 1, total: 1 });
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
