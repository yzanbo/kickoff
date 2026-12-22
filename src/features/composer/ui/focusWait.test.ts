import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { createFocusWait } from "./focusWait";

/** 偽の時計と、利用者の操作の見張り */
function setup() {
  const clock = createFakeScheduler();
  const watchers = new Set<() => void>();
  const wait = createFocusWait({
    frame: clock.frame,
    now: clock.now,
    onUserInput: (fn) => {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
  });
  /** 1 フレーム（16ms）進める */
  const frame = () => {
    clock.advance(16);
    clock.runFrames();
  };
  /** 予約と見張りが残っていない */
  const idle = () => clock.pending.frames === 0 && watchers.size === 0;
  return { clock, wait, frame, idle, userInput: () => [...watchers].forEach((fn) => fn()) };
}

test("移せるまで 1 フレームごとに試し、移せたら終わる", () => {
  const { wait, frame, idle } = setup();
  let tries = 0;
  wait(() => ++tries === 3);
  assert.equal(tries, 0);
  for (let i = 0; i < 5; i++) frame();
  assert.equal(tries, 3);
  assert.equal(idle(), true);
});

test("3 秒で見つからなければやめる（フレームが止まっていた間に過ぎたときは、もう試さない）", () => {
  const { clock, wait, frame, idle } = setup();
  let tries = 0;
  wait(() => (tries++, false));
  frame();
  clock.advance(3000);
  clock.runFrames();
  assert.equal(tries, 1);
  assert.equal(idle(), true);
});

test("待つ間に利用者が押した・キーを打ったら、移さない", () => {
  const { wait, frame, idle, userInput } = setup();
  let tries = 0;
  wait(() => (tries++, false));
  frame();
  userInput();
  frame();
  assert.equal(tries, 1);
  assert.equal(idle(), true);
});

test("次を頼むと、前の頼みはやめる", () => {
  const { wait, frame, idle } = setup();
  const tried: string[] = [];
  wait(() => (tried.push("前"), false));
  frame();
  wait(() => (tried.push("次"), true));
  frame();
  frame();
  assert.deepEqual(tried, ["前", "次"]);
  assert.equal(idle(), true);
});
