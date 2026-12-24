// 実行の状態から導く印（state.ts）のうち、アプリを終えると途中で止まる作業があるか（起動したときの再開の確かめで、続けるかを聞くチャット）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { PrepareReason } from "@shared/chat/chatLive";
import { newMessage } from "@shared/chat/outbox";
import { initialRunState, noCompaction, stopsMidWork } from "./state";
import type { ChatRunState, Phase } from "./types";

const at = (phase: Phase, held = 0): ChatRunState => {
  const s = initialRunState();
  const now = Array.from({ length: held }, (_, i) => newMessage({ now: "2026-12-01T00:00:00.000Z", newId: () => `m${i}` }, "途中で送った", {}, []));
  return { ...s, phase, outbox: { ...s.outbox, now } };
};
const preparing = (why: PrepareReason, held = 0) => stopsMidWork(at({ kind: "preparing", why, stopRequested: false }, held));

test("途中で止まる作業があるか: 送る準備・作業中・作業の終わりにすることの間はある。作業していなければない", () => {
  assert.deepEqual((["send", "inherit", "handoff_retry"] as const).map((why) => preparing(why)), [true, true, true]);
  assert.equal(stopsMidWork(at({ kind: "turn", id: "t", turn: "message", tell: "open", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null })), true);
  assert.equal(stopsMidWork(at({ kind: "settling", then: { compact: null, send: true }, stopRequested: false })), true);
  assert.equal(stopsMidWork(at({ kind: "idle" })), false);
});

test("途中で止まる作業があるか: 作業場所の移動・AI の切り替えで数えているだけならない。その間に預かった指示があれば、ある", () => {
  assert.deepEqual((["move_workplace", "switch_provider"] as const).map((why) => [preparing(why), preparing(why, 1)]), [[false, true], [false, true]]);
});
