import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskWait } from "@shared/tasks/testing";
import { showsWaitsEnded, splitRestoredWaits, waitsMarkOnMove } from "./waitModel";

const AT = "2026-12-01T00:00:00.000Z";

test("「✓」を出すか: 時刻があり、待つ側が完了・取消でなく、相手がすべて完了のときだけ", () => {
  const done = makeTaskWait(1, { state: "done" });
  assert.equal(showsWaitsEnded({ state: "design_checking", waits_ended_at: AT }, [done]), true);
  assert.equal(showsWaitsEnded({ state: "design_checking", waits_ended_at: null }, [done]), false);
  assert.equal(showsWaitsEnded({ state: "design_checking", waits_ended_at: AT }, []), false);
  assert.equal(showsWaitsEnded({ state: "design_checking", waits_ended_at: AT }, [done, makeTaskWait(2)]), false, "相手が作業に戻っている間は隠す");
  assert.equal(showsWaitsEnded({ state: "done", waits_ended_at: AT }, [done]), false);
});

test("状態を移したときに「✓」を消すか: 完了・取消になった・実装を新しく始めたときだけ", () => {
  const cleared = { waits_ended_at: null };
  assert.deepEqual(waitsMarkOnMove("implementing", "done", "menu"), cleared);
  assert.deepEqual(waitsMarkOnMove("spec_writing", "cancelled", undefined), cleared);
  assert.deepEqual(waitsMarkOnMove("design_checking", "impl_step_writing", "start"), cleared);
  assert.deepEqual(waitsMarkOnMove("design_checking", "implementing", undefined), cleared);
  assert.deepEqual(waitsMarkOnMove("design_checking", "implementing", "undo"), {});
  assert.deepEqual(waitsMarkOnMove("implementing", "impl_review_waiting", undefined), {});
  assert.deepEqual(waitsMarkOnMove("spec_writing", "design_writing", "start"), {});
});

test("控えの待ち: 自分・重なり・待ち合いは入れず、わけを返す。長い理由は切り、空の理由は「なし」にする", () => {
  const w = (number: number, reason: string | null = null) => ({ number, reason, created_at: AT });
  const edges = [{ from: 7, to: 3 }];
  const { keep, dropped } = splitRestoredWaits(3, [w(3, "自分"), w(5, "あ".repeat(250)), w(5, "2 つ目"), w(7), w(9, "  ")], edges);
  assert.deepEqual(
    keep.map((k) => [k.number, k.reason?.length ?? null, k.created_at]),
    [
      [5, 200, AT],
      [9, null, AT],
    ],
  );
  assert.deepEqual(dropped, [
    { target: 3, reason: "自分", why: "自分自身は待てません" },
    { target: 5, reason: "2 つ目", why: "同じ相手が 2 つあります" },
    { target: 7, reason: null, why: "互いに待ち合う形になります" },
  ]);
});
