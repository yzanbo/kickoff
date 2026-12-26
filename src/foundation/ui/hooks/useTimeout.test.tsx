import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { mount, run } from "@/foundation/ui/testing/render";
import { useTimeout } from "./useTimeout";

test("useTimeout: null で止まり、key で数え直す。裏へ回すと止まる", async () => {
  vi.useFakeTimers();
  try {
    let ms: number | null = 100;
    let key = 0;
    const ran: number[] = [];
    function T({ ms, k }: { ms: number | null; k: number }) {
      useTimeout(() => void ran.push(k), ms, k);
      return null;
    }
    const v = await mount(() => <T ms={ms} k={key} />);
    await run(() => vi.advanceTimersByTime(60));
    key = 1;
    await v.draw();
    await run(() => vi.advanceTimersByTime(60));
    assert.deepEqual(ran, []);
    await run(() => vi.advanceTimersByTime(40));
    assert.deepEqual(ran, [1]);
    key = 2;
    await v.draw();
    ms = null;
    await v.draw();
    await run(() => vi.advanceTimersByTime(500));
    assert.deepEqual(ran, [1]);
    ms = 100;
    await v.draw();
    await v.toBack();
    await run(() => vi.advanceTimersByTime(500));
    assert.deepEqual(ran, [1]);
  } finally {
    vi.useRealTimers();
  }
});
