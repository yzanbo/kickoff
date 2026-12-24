import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import type { TaskWait } from "@shared/tasks/waits";
import { waitsCardStateOf } from "./waitsCardModel";

const added = { projectId: 1, number: 145, waits: [{ id: 12, number: 126 }, { id: 13, number: 143 }] };
const wait = (id: number, number: number): TaskWait => ({ id, number, name: `タスク${number}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z" });
const detail = (...waits: TaskWait[]) => ({ task: makeTaskSummary(145, { waits }) });

test("waitsCardStateOf: 読めていない間は、外れたとは言わない。タスクがなければ、もう付いていない", () => {
  assert.deepEqual(waitsCardStateOf(added, undefined), { kind: "unknown" });
  assert.deepEqual(waitsCardStateOf(added, null), { kind: "gone" });
});

test("waitsCardStateOf: ［外す］は、この行で付けた待ちのうち、いまも残っているものだけ（前から付いていた相手・付け直した待ちには触らない）", () => {
  assert.deepEqual(waitsCardStateOf(added, detail(wait(12, 126), wait(13, 143), wait(9, 117))), { kind: "on", ids: [12, 13] });
  assert.deepEqual(waitsCardStateOf(added, detail(wait(13, 143))), { kind: "on", ids: [13] });
  // 人が外して付け直すと ID が変わる
  assert.deepEqual(waitsCardStateOf(added, detail(wait(20, 126), wait(21, 143))), { kind: "gone" });
});
