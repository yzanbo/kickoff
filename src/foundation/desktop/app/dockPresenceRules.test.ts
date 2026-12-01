import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createDockPresence, HIDE_AFTER_SHOW_MS } from "./dockPresenceRules";

function setup(visible: boolean) {
  const clock = manualClock();
  const calls: string[] = [];
  const presence = createDockPresence({ show: () => void calls.push("show"), hide: () => void calls.push("hide"), visible, clock });
  return { clock, calls, presence };
}

test("窓を閉じきったら消し、開いたら出す（同じ様子なら何もしない）", () => {
  const { calls, presence } = setup(true);
  presence.update(2);
  presence.update(1);
  assert.deepEqual(calls, []);
  presence.update(0);
  assert.deepEqual(calls, ["hide"]);
  presence.update(0);
  presence.update(1);
  presence.update(2);
  assert.deepEqual(calls, ["hide", "show"]);
});

test("窓を出さずに起動したら（ログイン時の起動）、すぐ消す", () => {
  const { calls, presence } = setup(true);
  presence.update(0);
  assert.deepEqual(calls, ["hide"]);
});

test("出してすぐ閉じたら、捨てられないところまで待ってから消す", async () => {
  const { clock, calls, presence } = setup(false);
  presence.update(1);
  await clock.advance(200);
  presence.update(0);
  assert.deepEqual(calls, ["show"]);
  await clock.advance(HIDE_AFTER_SHOW_MS - 200 - 1);
  assert.deepEqual(calls, ["show"]);
  await clock.advance(1);
  assert.deepEqual(calls, ["show", "hide"]);
});

test("待っている間に開き直したら消さない", async () => {
  const { clock, calls, presence } = setup(false);
  presence.update(1);
  presence.update(0);
  presence.update(1);
  await clock.advance(HIDE_AFTER_SHOW_MS * 2);
  assert.deepEqual(calls, ["show"]);
  assert.equal(clock.pending, 0);
});
