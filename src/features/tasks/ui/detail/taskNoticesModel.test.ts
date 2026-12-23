import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import { finishedNoticeOf, reviewCheckNoticeText } from "./taskNoticesModel";

test("レビュー確認の知らせ: 直す範囲の未対応だけを数える（仕様レビュー確認で実装側だけが残っていれば「指摘なし」のバッジと同じく、確かめるよう案内するだけ）", () => {
  // 未対応は全部で 3 件あるが、直す範囲（仕様の大グループでは仕様側）には 0 件
  assert.equal(reviewCheckNoticeText("spec", makeTaskSummary(1, { state: "spec_review_checking", open_findings_count: 3, fix_scope_open_count: 0 })), "レビュー結果を確認してください。");
  assert.equal(
    reviewCheckNoticeText("spec", makeTaskSummary(1, { state: "spec_review_checking", open_findings_count: 3, fix_scope_open_count: 2 })),
    "未対応のレビュー指摘が 2 件あります。直すか、理由を添えて見送ってください。",
  );
  assert.equal(
    reviewCheckNoticeText("impl", makeTaskSummary(1, { state: "impl_review_checking", open_findings_count: 1, fix_scope_open_count: 1 })),
    "未対応のレビュー指摘が 1 件あります。指摘を選んで修正するか、理由を添えて見送ってください。",
  );
  assert.equal(reviewCheckNoticeText("impl", makeTaskSummary(1, { state: "impl_review_checking", fix_scope_open_count: 0 })), "レビュー結果を確認し、問題がなければ完了確認へ進めてください。");
});

test("全部済んだ知らせ: 実装中は「実装 N」のステップ、実装後レビュー修正中は「修正 N」のステップと ☑ の付いた指摘の両方が済んだら、次の人の番の状態へ移すかを聞く", () => {
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 2 })), {
    to: "impl_review_waiting",
    text: "ステップが全部済みました。実装後レビュー待ちにしますか？",
  });
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixing", steps_total: 3, steps_checked: 3, fix_selected_total: 2, fix_selected_done: 2 })), {
    to: "impl_review_fixed",
    text: "☑ の付いた指摘とステップが全部済みました。実装後レビュー修正済みにしますか？",
  });
  // 実装後レビュー修正中は、片方だけ済んでも出さない（AI への案内と同じ決まり）
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixing", steps_total: 3, steps_checked: 3, fix_selected_total: 2, fix_selected_done: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixing", steps_total: 2, steps_checked: 1, fix_selected_total: 1, fix_selected_done: 1 })), null);
  // 残っている・数えるものがない・ほかの状態では出さない
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 2, steps_checked: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "implementing", steps_total: 0, steps_checked: 0 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_waiting", steps_total: 1, steps_checked: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "impl_review_fixed", steps_total: 1, steps_checked: 1 })), null);
});

test("全部済んだ知らせ: 仕様レビュー修正中は、☑ の付いた指摘（修正の記録の対象）が全部修正済みか見送りになったら仕様レビュー修正済みへ", () => {
  assert.deepEqual(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 2, fix_selected_done: 2 })), {
    to: "spec_review_fixed",
    text: "☑ の付いた指摘が全部済みました。仕様レビュー修正済みにしますか？",
  });
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 2, fix_selected_done: 1 })), null);
  assert.equal(finishedNoticeOf(makeTaskSummary(1, { state: "spec_review_fixing", fix_selected_total: 0, fix_selected_done: 0 })), null);
});
