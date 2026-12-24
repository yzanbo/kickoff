import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import type { TaskWait } from "@shared/tasks/waits";
import { waitsCardStateOf } from "./waitsCardModel";

const added = { projectId: 1, number: 145, waits: [{ id: 12, number: 126 }, { id: 13, number: 143 }] };
const wait = (id: number, number: number): TaskWait => ({ id, number, name: `タスク${number}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z" });
const read = (...waits: TaskWait[]) => ({ data: { task: makeTaskSummary(145, { waits }) }, loading: false, error: undefined });

test("waitsCardStateOf: 読めていない間は、外れたとは言わない。タスクがなければ、もう付いていない", () => {
  assert.deepEqual(waitsCardStateOf(added, { data: undefined, loading: true, error: undefined }), { kind: "unknown" });
  assert.deepEqual(waitsCardStateOf(added, { data: null, loading: false, error: undefined }), { kind: "gone" });
});

test("waitsCardStateOf: ［外す］は、この行で付けた待ちのうち、いまも残っているものだけ（前から付いていた相手・付け直した待ちには触らない）", () => {
  assert.deepEqual(waitsCardStateOf(added, read(wait(12, 126), wait(13, 143), wait(9, 117))), { kind: "on", ids: [12, 13], only: null });
  assert.deepEqual(waitsCardStateOf(added, read(wait(13, 143))), { kind: "on", ids: [13], only: [143] });
  // 人が外して付け直すと ID が変わる
  assert.deepEqual(waitsCardStateOf(added, read(wait(20, 126), wait(21, 143))), { kind: "gone" });
});

test("waitsCardStateOf: 読み直している間・失敗したあとは、前に読んだ中身に待ちがなくても、外れた・一部だけとは言わない。残っている分は外せる", () => {
  for (const patch of [{ loading: true }, { error: "つながりません" }]) {
    assert.deepEqual(waitsCardStateOf(added, { ...read(wait(9, 117)), ...patch }), { kind: "unknown" });
    assert.deepEqual(waitsCardStateOf(added, { ...read(wait(13, 143)), ...patch }), { kind: "on", ids: [13], only: null });
  }
});
