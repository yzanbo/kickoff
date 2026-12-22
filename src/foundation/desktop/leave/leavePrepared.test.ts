// 確かめが済んだあと、入力を止めたまま仕事を待つ間: 終える頼みが来なくても、必ず入力を戻す
import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { createPreparedLeaves, PREPARED_LIMIT_MS } from "./leavePrepared";
import type { LeaveEnd } from "./leaveSession";

const SCOPE = { windows: ["/popout/x?project=1"], under: [] };

function setup(confirm?: () => Promise<LeaveEnd>) {
  const clock = createFakeScheduler();
  const log: string[] = [];
  const ok: LeaveEnd = {
    ok: true,
    discard: async () => void log.push("discard"),
    undo: async () => void log.push("undo"),
    setHoldText: () => {},
    release: () => void log.push("release"),
  };
  const leaves = createPreparedLeaves({
    confirm: confirm ?? (async () => ok),
    close: (heads) => void log.push(`close ${heads.join()}`),
    timer: clock.timer,
    onExpired: () => void log.push("expired"),
  });
  return { clock, log, ok, leaves };
}

test("close は捨ててウィンドウを閉じてから入力を戻し、待つタイマーを残さない。もう 1 度終えても何もしない", async () => {
  const t = setup();
  const id = (await t.leaves.prepare(1, SCOPE, ""))!;
  await t.leaves.finish(1, id, "close");
  await t.leaves.finish(1, id, "release");
  assert.deepEqual(t.log, ["discard", "close /popout/x?project=1", "release"]);
  assert.equal(t.clock.pending.timers, 0);
});

test("先に捨ててから仕事に失敗したら、undo で戻してから入力を戻す。ほかの画面からの頼みは受けない", async () => {
  const t = setup();
  const id = (await t.leaves.prepare(1, SCOPE, ""))!;
  await t.leaves.finish(1, id, "discard");
  await t.leaves.finish(2, id, "close");
  await t.leaves.finish(1, id, "undo");
  assert.deepEqual(t.log, ["discard", "undo", "release"]);
});

test("仕事が返ってこなければ、上限で捨てたものも戻して入力を戻す", async () => {
  const t = setup();
  await t.leaves.prepare(1, SCOPE, "");
  t.clock.advance(PREPARED_LIMIT_MS);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(t.log, ["expired", "undo", "release"]);
});

test("頼んだ画面が、待っている間・確かめている間のどちらでなくなっても、入力を戻す", async () => {
  const t = setup();
  await t.leaves.prepare(1, SCOPE, "");
  t.leaves.lost(1);
  assert.deepEqual(t.log, ["release"]);
  const slow = deferred<LeaveEnd>();
  const u = setup(() => slow.promise);
  const id = u.leaves.prepare(1, SCOPE, "");
  u.leaves.lost(1);
  slow.resolve(u.ok);
  assert.equal(await id, null);
  assert.deepEqual(u.log, ["release"]);
});
