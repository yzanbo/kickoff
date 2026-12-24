import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent } from "./chatEvent";
import { eventSequence } from "./testing";
import { lastTurnSince } from "./turnEnds";

/** 前の作業（完了）のあとに続く記録を作り、最後の作業の始まりが、何番目の記録のあとか（0 = 初めから）を返す */
function startAfter(build: (add: ReturnType<typeof eventSequence>) => ChatEvent[]): number {
  const events = build(eventSequence());
  const since = lastTurnSince(events);
  return since === 0 ? 0 : events.findIndex((e) => e.id === since) + 1;
}

test("最後の作業の始まり: 終わりの記録がまだなくても、あっても、1 つ前の作業の終わりから。作業中に伝えた発言では区切らない", () => {
  assert.equal(startAfter(() => []), 0);
  assert.equal(startAfter((add) => [add("user", { text: "初めて" })]), 0);
  assert.equal(startAfter((add) => [add("user", { text: "初めて" }), add("result", { status: "cancelled" })]), 0);
  assert.equal(startAfter((add) => [add("result", { status: "completed" }), add("user", { text: "指示" }), add("user", { text: "伝えた" })]), 1);
  assert.equal(startAfter((add) => [add("result", { status: "completed" }), add("user", { text: "指示" }), add("user", { text: "伝えた" }), add("result", { status: "cancelled" })]), 1);
});

test("最後の作業の始まり: 例外で終わった作業（turn_end の付いた error）も終わりと数え、途中の失敗の知らせは数えない。失敗と結果が続けば同じ作業", () => {
  const before = (add: ReturnType<typeof eventSequence>) => [add("user", { text: "前" }), add("error", { message: "落ちた", turn_end: true })];
  assert.equal(startAfter((add) => [...before(add), add("user", { text: "指示" }), add("error", { message: "伝えられませんでした" })]), 2);
  assert.equal(startAfter((add) => [...before(add), add("user", { text: "指示" }), add("error", { message: "落ちた", turn_end: true }), add("result", { status: "failed" })]), 2);
});

test("最後の作業の始まり: 圧縮だけの実行の失敗は、発言がなくても別の作業。前に終わった作業のものを入れない", () => {
  for (const status of ["completed", "cancelled"] as const) {
    assert.equal(startAfter((add) => [add("user", { text: "指示" }), add("result", { status }), add("result", { status: "failed", network: true })]), 2);
    // 1 回目の圧縮は例外で終わった（前の作業とまとまる）。2 回目の圧縮の結果は、それとは別の作業
    assert.equal(startAfter((add) => [add("user", { text: "指示" }), add("result", { status }), add("error", { message: "落ちた", turn_end: true }), add("result", { status: "failed" })]), 3);
  }
});
