import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { historyFromLegacy, LEGACY_TASK_STATES, readTaskState, taskStateFromLegacy } from "./legacyStates";

test("古い 9 個の割り当て: 検討中 → 仕様作成・実行待ち → 実装待ち・実行中 → 実装中・レビューの 4 つ → 実装後レビューの状態。完了・取消はそのまま", () => {
  assert.deepEqual(
    LEGACY_TASK_STATES.map((s) => taskStateFromLegacy(s)),
    ["spec_writing", "impl_waiting", "implementing", "impl_review_waiting", "impl_reviewing", "impl_review_checking", "impl_review_fixing"],
  );
  assert.equal(taskStateFromLegacy("done"), "done");
  assert.equal(taskStateFromLegacy("cancelled"), "cancelled");
  // 指摘を直したあとのレビュー待ち（古い needs_re_review）は実装後レビュー修正済み。ほかの状態には効かない
  assert.equal(taskStateFromLegacy("review_waiting", true), "impl_review_fixed");
  assert.equal(taskStateFromLegacy("confirming", true), "impl_review_checking");
  // いまの状態はそのまま
  for (const s of TASK_STATES) assert.equal(taskStateFromLegacy(s, true), s);
});

test("readTaskState: いまの状態はそのまま、古い状態は割り当て、どちらでもなければ null", () => {
  assert.equal(readTaskState("impl_review_fixed"), "impl_review_fixed");
  assert.equal(readTaskState("running"), "implementing");
  assert.equal(readTaskState("review_waiting"), "impl_review_waiting");
  assert.equal(readTaskState("x"), null);
  assert.equal(readTaskState(3), null);
});

test("historyFromLegacy: レビュー指摘修正中から入ったレビュー待ちは、入った行も出た行も実装後レビュー修正済み", () => {
  const history = [
    { from: "running", to: "review_waiting", at: "1" },
    { from: "review_waiting", to: "reviewing", at: "2" },
    { from: "reviewing", to: "confirming", at: "3" },
    { from: "confirming", to: "review_fixing", at: "4" },
    { from: "review_fixing", to: "review_waiting", at: "5" },
    { from: "review_waiting", to: "done", at: "6" },
  ] as const;
  assert.deepEqual(historyFromLegacy(history), [
    { from: "implementing", to: "impl_review_waiting", at: "1" },
    { from: "impl_review_waiting", to: "impl_reviewing", at: "2" },
    { from: "impl_reviewing", to: "impl_review_checking", at: "3" },
    { from: "impl_review_checking", to: "impl_review_fixing", at: "4" },
    { from: "impl_review_fixing", to: "impl_review_fixed", at: "5" },
    { from: "impl_review_fixed", to: "done", at: "6" },
  ]);
  // いまの状態の履歴はそのまま
  const current = [{ from: "impl_review_fixing", to: "impl_review_fixed" }, { from: "impl_review_fixed", to: "impl_reviewing" }] as const;
  assert.deepEqual(historyFromLegacy(current), current);
});
