// 起動できないときの問いを、会議の録音の様子で待つ
import assert from "node:assert/strict";
import { test } from "vitest";
import { holdAskingFor } from "./holdAsking";
import type { RecorderSession } from "./recorderModel";

const sessionOf = (phase: RecorderSession["phase"]): RecorderSession => ({ id: "a", pid: 1, phase, elapsedMs: 0, elapsedAt: 0, question: null, notices: [] });

/** 録音のコマンドの偽のつながり（after = 待ったあとの様子） */
function fakeLink(connected: boolean, first: RecorderSession | null, after: RecorderSession | null = first) {
  let session = first;
  const waited: number[] = [];
  return {
    waited,
    connect: async () => connected,
    session: () => session,
    until: async (pred: (s: RecorderSession | null) => boolean, ms: number) => {
      waited.push(ms);
      session = after;
      return pred(session);
    },
  };
}

test("録っている間は聞かず、動いていなければすぐ聞く", async () => {
  assert.equal(await holdAskingFor(null), false);
  assert.equal(await holdAskingFor(fakeLink(false, null)), false);
  const recording = fakeLink(true, sessionOf("recording"));
  assert.deepEqual([await holdAskingFor(recording), recording.waited], [true, []]);
});

test("録り終えて書いている間は、書き終えるまで待ってから聞く。待つ上限を過ぎても聞く", async () => {
  const done = fakeLink(true, sessionOf("finishing"), null);
  assert.deepEqual([await holdAskingFor(done), done.waited], [false, [30_000]]);
  assert.equal(await holdAskingFor(fakeLink(true, sessionOf("finishing"))), false);
});
