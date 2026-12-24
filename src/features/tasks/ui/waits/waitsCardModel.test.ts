import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskWait } from "@shared/tasks/waits";
import { waitsCardStateOf } from "./waitsCardModel";

const added = { projectId: 1, number: 145, waits: [{ id: 12, number: 126 }, { id: 13, number: 143 }] };
const wait = (id: number, number: number): TaskWait => ({ id, number, name: `タスク${number}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z" });

test("waitsCardStateOf: もうないと確かめるまでは、外れたとは言わない", () => {
  assert.deepEqual(waitsCardStateOf(added, [], []), { kind: "unknown" });
  assert.deepEqual(waitsCardStateOf(added, [], [12]), { kind: "unknown" });
  assert.deepEqual(waitsCardStateOf(added, [], [12, 13]), { kind: "gone" });
});

test("waitsCardStateOf: ［外す］は、この行で付けた待ちのうち、いまも残っているものだけ（前から付いていた相手・付け直した待ちには触らない）", () => {
  assert.deepEqual(waitsCardStateOf(added, [wait(12, 126), wait(13, 143), wait(9, 117)], []), { kind: "on", ids: [12, 13], only: null });
  assert.deepEqual(waitsCardStateOf(added, [wait(13, 143)], [12]), { kind: "on", ids: [13], only: [143] });
  assert.deepEqual(waitsCardStateOf(added, [wait(13, 143)], []), { kind: "on", ids: [13], only: null }, "確かめるまでは、一部だけとも言わない");
  // 人が外して付け直すと ID が変わる
  assert.deepEqual(waitsCardStateOf(added, [wait(20, 126), wait(21, 143)], [12, 13]), { kind: "gone" });
});
