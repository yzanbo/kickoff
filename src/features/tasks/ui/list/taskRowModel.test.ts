import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import type { TaskWait } from "@shared/tasks/waits";
import { progressTipOf, rowWaitsOf } from "./taskRowModel";

const tip = (patch: Parameters<typeof makeTaskSummary>[1]) => progressTipOf(makeTaskSummary(1, patch));

test("進みの乗せた文: 数えているもの（リストの名前・レビューの側の観点・直す指摘）と数と、数の意味を言う", () => {
  assert.equal(tip({ state: "implementing", steps_checked: 3, steps_total: 5, steps_list: { kind: "impl", number: 2 } }), "実装 2 のステップ 3/5（チェック済み / 全部）");
  assert.equal(tip({ state: "impl_review_fixed", steps_checked: 2, steps_total: 2, steps_list: { kind: "fix", number: 1 } }), "修正 1 のステップ 2/2（チェック済み / 全部）");
  assert.equal(tip({ state: "spec_reviewing", steps_checked: 1, steps_total: 4 }), "仕様レビューの観点 1/4（確認済み / 全部）");
  assert.equal(tip({ state: "impl_reviewing", steps_checked: 0, steps_total: 3 }), "実装後レビューの観点 0/3（確認済み / 全部）");
  assert.equal(tip({ state: "spec_review_fixing", steps_checked: 1, steps_total: 3 }), "直す指摘 1/3（修正済みか見送り / 全部）");
  // リストが分からない（控え）ときは「ステップ」
  assert.equal(tip({ state: "done", steps_checked: 4, steps_total: 4 }), "ステップ 4/4（チェック済み / 全部）");
});

test("進みの乗せた文: 出さない状態（仕様作成・確認・修正済み・実装待ち）と、数えるものがないときは null", () => {
  for (const state of ["spec_writing", "spec_review_checking", "spec_review_fixed", "impl_waiting"] as const) {
    assert.equal(tip({ state, steps_checked: 1, steps_total: 2, steps_list: { kind: "impl", number: 1 } }), null);
  }
  assert.equal(tip({ state: "implementing", steps_checked: 0, steps_total: 0 }), null);
});

const wait = (number: number, patch: Partial<TaskWait> = {}): TaskWait => ({ id: number, number, name: `タスク${number}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z", ...patch });
const waitsText = (patch: Parameters<typeof makeTaskSummary>[1]) => rowWaitsOf(makeTaskSummary(1, patch))?.text ?? null;

test("完了待ちの行: 取消の相手と済んでいない相手を並べ、終わったら「✓」、待つ側が完了・取消なら出さない", () => {
  const cancelled = wait(126, { state: "cancelled" });
  assert.equal(waitsText({ waits: [cancelled, wait(143)] }), "0126 は取消になりました · 0143 の完了待ち");
  assert.equal(waitsText({ waits: [wait(126, { state: "done" })], waits_ended: true }), "✓ 待ちが終わりました");
  // 「✓」を見たあと・はじめから待ちがない
  assert.equal(waitsText({ waits: [wait(126, { state: "done" })] }), null);
  assert.equal(waitsText({ state: "done", waits: [wait(143)] }), null);
});
