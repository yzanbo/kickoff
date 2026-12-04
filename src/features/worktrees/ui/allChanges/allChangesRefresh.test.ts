import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { ALL_CHANGES_DELAY_MS, createRefreshQueue } from "./allChangesRefresh";

/** 頼まれた回（聞いたプロジェクト）を覚え、終わらせる関数を返す偽の数え */
function setup() {
  const timers = createFakeScheduler();
  const runs: number[][] = [];
  const finishers: (() => void)[] = [];
  const queue = createRefreshQueue({
    timers,
    run: (ids) => {
      runs.push(ids);
      return new Promise<void>((resolve) => finishers.push(resolve));
    },
  });
  /** いちばん古い回を終わらせ、そのあとの予約が入るまで進める */
  const finish = async () => {
    finishers.shift()!();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { timers, runs, queue, finish };
}

test("createRefreshQueue: 続けて届いた頼みは、最初の頼みから待つ 1 回にまとめる（届くたびに待ち直さない）", () => {
  const { timers, runs, queue } = setup();
  queue.request([1]);
  timers.advance(ALL_CHANGES_DELAY_MS - 100);
  queue.request([2, 1]);
  assert.deepEqual(runs, []);
  timers.advance(100);
  assert.deepEqual(runs, [[1, 2]]);
});

test("createRefreshQueue: 急ぐ頼み（ウィンドウに戻った）は、待っている回を早める", () => {
  const { timers, runs, queue } = setup();
  queue.request([1]);
  queue.request([2], 0);
  timers.advance(0);
  assert.deepEqual(runs, [[1, 2]]);
  timers.advance(ALL_CHANGES_DELAY_MS);
  assert.equal(runs.length, 1);
});

test("createRefreshQueue: 聞いている最中の頼みは、終わってから聞く（重ねて聞かない）", async () => {
  const { timers, runs, queue, finish } = setup();
  queue.request([1], 0);
  timers.advance(0);
  queue.request([2]);
  queue.request([3], 0);
  timers.advance(ALL_CHANGES_DELAY_MS);
  assert.deepEqual(runs, [[1]]);
  await finish();
  // 最中に頼まれたうち、いちばん急ぐ待ちで
  timers.advance(0);
  assert.deepEqual(runs, [[1], [2, 3]]);
});

test("createRefreshQueue: やめたら、待っている頼みも新しい頼みも聞かない", () => {
  const { timers, runs, queue } = setup();
  queue.request([1]);
  queue.stop();
  queue.request([2], 0);
  timers.advance(ALL_CHANGES_DELAY_MS);
  assert.deepEqual(runs, []);
  assert.equal(timers.pending.timers, 0);
});
