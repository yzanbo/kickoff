import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { until } from "@/foundation/core/testing/until";
import { guardClose, type GuardedWindow } from "./closeGuard";

/** close を呼ぶと受け手に聞き、止められなければ閉じるウィンドウ */
function fakeWindow() {
  const listeners: ((e: { preventDefault(): void }) => void)[] = [];
  let closed = false;
  const win: GuardedWindow = {
    on: (_event, listener) => listeners.push(listener),
    isDestroyed: () => closed,
    close: () => {
      let stopped = false;
      for (const listener of listeners) listener({ preventDefault: () => void (stopped = true) });
      if (!stopped) closed = true;
    },
  };
  return { win, closed: () => closed };
}

test("guardClose: 閉じる前に止めて確かめ、よければ聞き直さずに閉じる", async () => {
  const { win, closed } = fakeWindow();
  const ask = vi.fn(async () => true);
  guardClose(win, () => ask);
  win.close();
  assert.equal(closed(), false);
  await until(closed);
  assert.equal(ask.mock.calls.length, 1);
});

test("guardClose: キャンセルしたら閉じない。次に閉じるときは、また聞く", async () => {
  const { win, closed } = fakeWindow();
  const ask = vi.fn(async () => false);
  guardClose(win, () => ask);
  win.close();
  await Promise.allSettled(ask.mock.results.map((r) => r.value));
  assert.equal(closed(), false);
  ask.mockResolvedValue(true);
  win.close();
  await until(closed);
  assert.equal(ask.mock.calls.length, 2);
});

test("guardClose: 確かめが失敗しても閉じられる。確かめる物がなければ止めない", async () => {
  const failing = fakeWindow();
  guardClose(failing.win, () => () => Promise.reject(new Error("確かめの不具合")));
  failing.win.close();
  await until(failing.closed);
  const free = fakeWindow();
  guardClose(free.win, () => null);
  free.win.close();
  assert.equal(free.closed(), true);
});
