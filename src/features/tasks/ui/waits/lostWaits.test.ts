import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskWait } from "@shared/tasks/waits";
import { isSettled, lostWaitsOf } from "./lostWaits";

const wait = (id: number): TaskWait => ({ id, number: 100 + id, name: `タスク${id}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z" });

test("isSettled: 読めているときだけ信じる。最初の描画・読み直している間・失敗したあとは、中身があっても古いかもしれない", () => {
  const read = { data: {}, loading: false, error: undefined };
  assert.equal(isSettled(read, false), true);
  assert.equal(isSettled({ ...read, data: null }, false), true, "null は、読めてタスクがなかった");
  assert.equal(isSettled(read, true), false);
  assert.equal(isSettled({ ...read, loading: true }, false), false);
  assert.equal(isSettled({ ...read, error: "つながりません" }, false), false);
  assert.equal(isSettled({ ...read, data: undefined }, false), false);
});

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
