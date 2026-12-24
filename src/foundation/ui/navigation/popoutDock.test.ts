import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { closeWhenDocked, DOCK_WAIT_MS } from "./popoutDock";

/** 閉じた回数を数えるウィンドウ（デスクトップアプリの closeSelf）と、docked の届け方・時計 */
function stubWindow() {
  const closed = vi.fn();
  vi.stubGlobal("window", { kickoff: { windows: { closeSelf: closed } } });
  onTestFinished(() => void vi.unstubAllGlobals());
  let handler: ((m: { key: string }) => void) | null = null;
  const onDocked = (h: (m: { key: string }) => void) => {
    handler = h;
    return () => void (handler = null);
  };
  return { closed: () => closed.mock.calls.length, clock: createFakeScheduler(), onDocked, deliver: (key: string) => handler?.({ key }) };
}

test("closeWhenDocked: 自分の key の docked が届いたら閉じ、ほかの key では閉じない", () => {
  const { closed, clock, onDocked, deliver } = stubWindow();
  closeWhenDocked("/popout/side", null, onDocked, clock);
  deliver("/popout/sidebar");
  assert.equal(closed(), 0);
  deliver("/popout/side");
  assert.equal(closed(), 1);
  // 届いたあとは時間がたっても閉じ直さない
  clock.advance(DOCK_WAIT_MS);
  assert.equal(closed(), 1);
});

test("closeWhenDocked: docked が来なくても DOCK_WAIT_MS たったら閉じる（メインのウィンドウが応えないとき）", () => {
  const { closed, clock, onDocked } = stubWindow();
  closeWhenDocked("/popout/side", null, onDocked, clock);
  clock.advance(DOCK_WAIT_MS - 1);
  assert.equal(closed(), 0);
  clock.advance(1);
  assert.equal(closed(), 1);
});

test("closeWhenDocked: 戻す頼みが受け取られるまでは、どれだけ待っても閉じず、受け取られてから数える（閉じていたメインのウィンドウを開いている間に、中身をなくさない）", async () => {
  const { closed, clock, onDocked } = stubWindow();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  closeWhenDocked("/popout/side", promise, onDocked, clock);
  clock.advance(DOCK_WAIT_MS * 5);
  assert.equal(closed(), 0);
  resolve(true);
  await promise;
  clock.advance(DOCK_WAIT_MS - 1);
  assert.equal(closed(), 0);
  clock.advance(1);
  assert.equal(closed(), 1);
});

test("closeWhenDocked: 戻す頼みが受け取られずに終わったら、中身を持ったまま閉じない", async () => {
  const { closed, clock, onDocked, deliver } = stubWindow();
  const taken = Promise.resolve(false);
  closeWhenDocked("/popout/side", taken, onDocked, clock);
  await taken;
  clock.advance(DOCK_WAIT_MS);
  deliver("/popout/side");
  assert.equal(closed(), 0);
});

test("closeWhenDocked: 受け取られたと返るのと docked がどちらの順に届いても、閉じるのは 1 回", async () => {
  const { closed, clock, onDocked, deliver } = stubWindow();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  closeWhenDocked("/popout/side", promise, onDocked, clock);
  deliver("/popout/side");
  resolve(true);
  await promise;
  clock.advance(DOCK_WAIT_MS);
  assert.equal(closed(), 1);
});
