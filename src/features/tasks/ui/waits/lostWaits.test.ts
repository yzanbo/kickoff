import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskWait } from "@shared/tasks/waits";
import { lostWaitsOf } from "./lostWaits";

const wait = (id: number): TaskWait => ({ id, number: 100 + id, name: `タスク${id}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z" });

test("lostWaitsOf: 読めたときだけ、ない待ちを足す。読み直している間・失敗したあとは、前に確かめた分だけを保つ", () => {
  assert.deepEqual(lostWaitsOf([], [1, 2], [wait(1)], false), []);
  const lost = lostWaitsOf([], [1, 2], [wait(1), wait(9)], true);
  assert.deepEqual(lost, [2]);
  assert.equal(lostWaitsOf(lost, [1, 2], [wait(1)], false), lost, "変わらなければ同じ配列（描き直しを続けない）");
  assert.deepEqual(lostWaitsOf(lost, [1, 2], [], false), [2]);
  assert.deepEqual(lostWaitsOf(lost, [1, 2], [], true), [1, 2]);
});

test("lostWaitsOf: いまの中身にあれば、前にないと見ていても、ある", () => {
  assert.deepEqual(lostWaitsOf([1, 2], [1, 2], [wait(1)], false), [2]);
});
