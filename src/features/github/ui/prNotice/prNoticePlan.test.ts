import assert from "node:assert/strict";
import { test } from "vitest";
import { tryEach } from "./prNoticePlan";

test("チャットの片付けは途中で失敗しても残りを試し、失敗をまとめて返す", async () => {
  const done: number[] = [];
  const failures = await tryEach([1, 2, 3], async (id) => {
    if (id === 2) throw new Error("見つかりません");
    done.push(id);
  });
  assert.deepEqual(done, [1, 3]);
  assert.deepEqual(failures, ["見つかりません"]);
  assert.deepEqual(await tryEach([], async () => undefined), []);
});
