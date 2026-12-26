// 頼まれた仕事が済むまで、終えるのを待つ
import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { HOLD_ASK_MS, HOLD_POLL_MS, HOLD_SILENT_MS, HOLD_STILL_MS, holdQuit } from "./quitHold";

/** 残りの数を手で変えられる待ち。left が null なら、コアが答えない。askMs = 1 回聞くのにかかる時間 */
function start(first: number | null, { alive = true, askMs = 0 } = {}) {
  const clock = manualClock();
  const t = { left: first, entered: [] as (number | null)[], leaves: 0, reopen: () => {} };
  const skip = new AbortController();
  let end: string | null = null;
  const done = holdQuit(
    {
      remaining: async () => {
        if (askMs > 0) await clock.sleep(askMs);
        if (t.left === null) throw new Error("答えません");
        return t.left;
      },
      alive: () => alive,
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

test("待つものがない・コアが動いていないときは、ウィンドウを隠さずにすぐ終える", async () => {
  for (const h of [start(0), start(null, { alive: false })]) {
    assert.equal(await h.done, "done");
    assert.deepEqual(h.t.entered, []);
  }
});

test("動いているコアが初めに答えなくても、隠して聞き直す。答えたら残りが済むまで待ち、答えないままなら終える", async () => {
  const late = start(null);
  await late.advance(HOLD_SILENT_MS / 2);
  assert.deepEqual([late.end(), late.t.entered], [null, [null]]);
  late.t.left = 2;
  await late.advance(HOLD_SILENT_MS);
  assert.equal(late.end(), null);
  late.t.left = 0;
  await late.advance(1000);
  assert.equal(await late.done, "done");
  const never = start(null);
  await never.advance(HOLD_SILENT_MS + 1000);
  assert.equal(await never.done, "stuck");
});

test("聞くのにかかった時間も、答えない時間に数える", async () => {
  const h = start(null, { askMs: HOLD_ASK_MS });
  await h.advance(HOLD_SILENT_MS + 2 * HOLD_ASK_MS);
  assert.equal(await h.done, "stuck");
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
