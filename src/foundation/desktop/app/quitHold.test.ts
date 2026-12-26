// 頼まれた仕事が済むまで、終えるのを待つ
import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { HOLD_POLL_MS, HOLD_SILENT_MS, HOLD_STILL_MS, holdQuit } from "./quitHold";

/** 残りの数を手で変えられる待ち。left が null なら、コアが答えない */
function start(first: number | null) {
  const clock = manualClock();
  const t = { left: first, entered: [] as number[], leaves: 0, reopen: () => {} };
  const skip = new AbortController();
  let end: string | null = null;
  const done = holdQuit(
    {
      remaining: async () => {
        if (t.left === null) throw new Error("答えません");
        return t.left;
      },
      enter: (n, onReopen) => {
        t.entered.push(n);
        t.reopen = onReopen;
        return () => void t.leaves++;
      },
      clock,
    },
    skip.signal,
  ).then((how) => (end = how));
  /** 1 回聞くごとに時計を進め、聞いた答えが届くのを待つ（まとめて進めると、答えより先に時計だけが進む） */
  const advance = async (ms: number) => {
    for (let at = 0; at < ms; at += HOLD_POLL_MS) {
      await clock.advance(HOLD_POLL_MS);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return { t, skip, done, end: () => end, advance };
}

test("待つものがない・コアに聞けないときは、ウィンドウを隠さずにすぐ終える", async () => {
  for (const first of [0, null]) {
    const h = start(first);
    assert.equal(await h.done, "done");
    assert.deepEqual(h.t.entered, []);
  }
});

test("進んでいる間は、いくら長くても待ち、全部済んだら終える", async () => {
  const h = start(5);
  for (let left = 5; left > 0; left--) {
    h.t.left = left;
    await h.advance(HOLD_STILL_MS - 1000);
    assert.equal(h.end(), null, `残り ${left} 件`);
  }
  h.t.left = 0;
  await h.advance(1000);
  assert.equal(await h.done, "done");
  assert.deepEqual([h.t.entered, h.t.leaves], [[5], 1]);
});

test("開き直したら終えるのをやめ、もう一度終了を頼まれたら待たずに終える", async () => {
  const reopened = start(3);
  await reopened.advance(1000);
  reopened.t.reopen();
  assert.equal(await reopened.done, "reopened");
  const skipped = start(3);
  await skipped.advance(1000);
  skipped.skip.abort();
  assert.equal(await skipped.done, "skipped");
  assert.deepEqual([reopened.t.leaves, skipped.t.leaves], [1, 1]);
});

test("1 件が進まない・コアが続けて答えないときは、待つのをやめて終える。少し答えないだけなら待つ", async () => {
  const still = start(2);
  await still.advance(HOLD_STILL_MS + 1000);
  assert.equal(await still.done, "stuck");
  const silent = start(2);
  await silent.advance(1000);
  silent.t.left = null;
  await silent.advance(HOLD_SILENT_MS / 2);
  silent.t.left = 1;
  await silent.advance(HOLD_SILENT_MS);
  assert.equal(silent.end(), null);
  silent.t.left = null;
  await silent.advance(HOLD_SILENT_MS + 1000);
  assert.equal(await silent.done, "stuck");
});
