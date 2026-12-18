import assert from "node:assert/strict";
import { test } from "vitest";
import { aiViewpointBlock, beginPlanOf, partForSide, reviewBackOf, reviewLeaveOf } from "./reviewRoundModel";

test("beginPlanOf: 進行中は比べずに続け、中断中は見ていたものが同じなら続き・違えば（比べられなければ）閉じて新しい回。なければ新しい回", () => {
  assert.deepEqual(beginPlanOf(undefined, "a"), { kind: "new" });
  // ［続ける］で止まったレビューを続けるのは中断ではないので、中身が変わっていても比べない
  assert.deepEqual(beginPlanOf({ id: 1, status: "in_progress", snapshot: "a" }, "b"), { kind: "continue", id: 1 });
  assert.deepEqual(beginPlanOf({ id: 1, status: "in_progress", snapshot: null }, null), { kind: "continue", id: 1 });
  assert.deepEqual(beginPlanOf({ id: 2, status: "interrupted", snapshot: "a" }, "a"), { kind: "resume", id: 2 });
  assert.deepEqual(beginPlanOf({ id: 2, status: "interrupted", snapshot: "a" }, "b"), { kind: "restart", closeId: 2 });
  // 比べられない（場所がない・Git が失敗した）ときは、変わっていないと言い切れないので新しい回
  assert.deepEqual(beginPlanOf({ id: 2, status: "interrupted", snapshot: null }, null), { kind: "restart", closeId: 2 });
  assert.deepEqual(beginPlanOf({ id: 2, status: "interrupted", snapshot: "a" }, null), { kind: "restart", closeId: 2 });
});

test("reviewBackOf: 戻る先は、状態の履歴の最後の行がいまのレビュー中へ入った行なら、その from。分からなければ流れの 1 つ前", () => {
  assert.equal(reviewBackOf({ from: "impl_review_fixed", to: "impl_reviewing" }, "impl_reviewing"), "impl_review_fixed");
  assert.equal(reviewBackOf({ from: "done", to: "spec_reviewing" }, "spec_reviewing"), "done");
  assert.equal(reviewBackOf(undefined, "impl_reviewing"), "impl_review_waiting");
  assert.equal(reviewBackOf({ from: "implementing", to: "impl_review_waiting" }, "spec_reviewing"), "spec_writing");
  assert.equal(reviewBackOf(undefined, "implementing"), null);
});

test("reviewLeaveOf: 確認へは終えてから（回が始まる前は断る）、ほかは中断して戻してから移す（行き先が戻る先なら戻すだけ）。人の元に戻すは確認へ戻しても終えない", () => {
  assert.equal(reviewLeaveOf("implementing", "done", true, "impl_waiting"), null);
  assert.equal(reviewLeaveOf("impl_reviewing", "impl_reviewing", true, "impl_review_waiting"), null);
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "impl_review_checking", true, "impl_review_waiting"), { kind: "finish" });
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "impl_review_checking", false, "impl_review_waiting"), { kind: "not_started" });
  // 側の違う確認は、ほかの行き先と同じ
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "spec_review_checking", true, "impl_review_waiting"), { kind: "interrupt", back: "impl_review_waiting", then: "spec_review_checking" });
  assert.deepEqual(reviewLeaveOf("spec_reviewing", "done", false, "spec_writing"), { kind: "interrupt", back: "spec_writing", then: "done" });
  assert.deepEqual(reviewLeaveOf("spec_reviewing", "spec_writing", true, "spec_writing"), { kind: "interrupt", back: "spec_writing", then: null });
  // 確認から入り直したレビュー: AI は終えて戻る。回が始まる前は終える回がないので、中断して戻すのと同じ
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "impl_review_checking", true, "impl_review_checking"), { kind: "finish" });
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "impl_review_checking", false, "impl_review_checking"), { kind: "interrupt", back: "impl_review_checking", then: null });
  // 人の「中断して戻す」は、戻る先が確認でも中断（終えるかは人が「終えて確認にする」で選ぶ）
  assert.deepEqual(reviewLeaveOf("impl_reviewing", "impl_review_checking", true, "impl_review_checking", true), { kind: "interrupt", back: "impl_review_checking", then: null });
});

test("aiViewpointBlock: AI は ☑ の観点を直せない・消せない・外せない（ステップと同じ文の形）。partForSide: 仕様レビューは部分なし、実装後レビューは省けばコード", () => {
  assert.equal(aiViewpointBlock({ id: 3, checked_at: null }), null);
  assert.equal(aiViewpointBlock({ id: 3, checked_at: "2026-12-01T00:00:00Z" }), "観点 ID 3 はチェック済みなので、AI は変えられません。誤りに気づいたら、チャットで利用者に伝えてください");
  assert.equal(partForSide("spec", "code"), null);
  assert.equal(partForSide("impl", undefined), "code");
  assert.equal(partForSide("impl", null), "code");
  assert.equal(partForSide("impl", "spec"), "spec");
});
