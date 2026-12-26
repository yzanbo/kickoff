// 会議の録音を始めさせない理由と、終える前の待ちの間に止めておくこと
import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { createStartGate, QUITTING_TEXT } from "./startGate";

function setup(recording = false) {
  const t = { recording, stops: 0, notes: [] as string[] };
  const gate = createStartGate({
    recording: () => t.recording,
    stop: async () => {
      t.stops++;
      t.recording = false;
    },
    notify: (_title, body) => void t.notes.push(body),
  });
  return { t, gate };
}

test("終える前の待ち: 録っていれば止め、待つ間は断って理由を知らせる。開き直したら、また始められる", async () => {
  const { t, gate } = setup(true);
  assert.equal(gate.refused(), false);
  await gate.beforeHold();
  assert.equal(t.stops, 1);
  assert.deepEqual([gate.refused(), gate.reason(), t.notes], [true, QUITTING_TEXT, [QUITTING_TEXT]]);
  gate.onReopen();
  assert.deepEqual([gate.refused(), gate.reason(), t.notes.length], [false, null, 1]);
});

test("終える前の待ち: 起こしている途中の録音は、起き終えるのを待って止める。その前に開き直していたら止めない。起こせなかったときは何もしない", async () => {
  for (const reopened of [false, true]) {
    const { t, gate } = setup();
    const starting = deferred<void>();
    void gate.spawning(starting.promise);
    const held = gate.beforeHold();
    if (reopened) gate.onReopen();
    t.recording = true;
    starting.resolve();
    await held;
    assert.equal(t.stops, reopened ? 0 : 1);
  }
  const { t, gate } = setup();
  await gate.spawning(Promise.reject(new Error("起こせません"))).catch(() => {});
  await gate.beforeHold();
  assert.equal(t.stops, 0);
});

test("始めさせない理由は持ち主ごとに持ち、片方を外しても、もう片方は残る", () => {
  const { gate } = setup();
  gate.set("updates", "更新を入れています");
  gate.set("restore", "控えに戻しています");
  gate.set("updates", null);
  assert.equal(gate.reason(), "控えに戻しています");
  // 更新・控えに戻す間の断りは、コアが理由を知らせる
  assert.equal(gate.refused(), false);
});
