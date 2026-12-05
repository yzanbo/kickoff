import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { closeWhenDocked, DOCK_WAIT_MS } from "./popoutDock";

/** 閉じた回数を数えるウィンドウ（デスクトップアプリの closeSelf） */
function stubWindow() {
  const closed = vi.fn();
  vi.stubGlobal("window", { kickoff: { windows: { closeSelf: closed } } });
  onTestFinished(() => void vi.unstubAllGlobals());
  return { closed, clock: createFakeScheduler() };
}

test("closeWhenDocked: 自分の key の docked が届いたら閉じ、ほかの key では閉じない", () => {
  const { closed, clock } = stubWindow();
  let deliver: (m: { key: string }) => void = () => {};
  closeWhenDocked("/popout/side", DOCK_WAIT_MS, (handler) => ((deliver = handler), () => {}), clock);
  deliver({ key: "/popout/sidebar" });
  assert.equal(closed.mock.calls.length, 0);
  deliver({ key: "/popout/side" });
  assert.equal(closed.mock.calls.length, 1);
  // 届いたあとは時間がたっても閉じ直さない
  clock.advance(DOCK_WAIT_MS);
  assert.equal(closed.mock.calls.length, 1);
});

test("closeWhenDocked: docked が来なくても waitMs たったら閉じる（メインのウィンドウが応えないとき）", () => {
  const { closed, clock } = stubWindow();
  closeWhenDocked("/popout/side", 500, () => () => {}, clock);
  clock.advance(499);
  assert.equal(closed.mock.calls.length, 0);
  clock.advance(1);
  assert.equal(closed.mock.calls.length, 1);
});
