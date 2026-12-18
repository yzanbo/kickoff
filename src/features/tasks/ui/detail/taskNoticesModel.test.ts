import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import { finishedNoticeOf } from "./taskNoticesModel";

test("全部済んだ知らせ: 実装中は「実装 N」、実装後レビュー修正中は「直し N」の全部にチェックで、次の人の番の状態へ移すかを聞く", () => {
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 2 })), {
    to: "impl_review_waiting",
    text: "ステップが全部チェック済みです。実装後レビュー待ちにしますか？",
  });
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixing", steps_total: 3, steps_checked: 3, fix_selected_total: 2, fix_selected_done: 0 })), {
    to: "impl_review_fixed",
    text: "ステップが全部チェック済みです。実装後レビュー修正済みにしますか？",
  });
  // 残っている・数えるものがない・ほかの状態では出さない（実装後レビュー修正中は、直す指摘が全部済んでもステップで決める）
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 0, steps_checked: 0 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixing", steps_total: 2, steps_checked: 1, fix_selected_total: 1, fix_selected_done: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_waiting", steps_total: 1, steps_checked: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixed", steps_total: 1, steps_checked: 1 })), null);
});

test("全部済んだ知らせ: 仕様レビュー修正中は、直す指摘（修正の記録の対象）が全部修正済みか見送りになったら仕様レビュー修正済みへ", () => {
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 2, fix_selected_done: 2 })), {
    to: "spec_review_fixed",
    text: "直す指摘が全部済みました。仕様レビュー修正済みにしますか？",
  });
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 2, fix_selected_done: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 0, fix_selected_done: 0 })), null);
});
