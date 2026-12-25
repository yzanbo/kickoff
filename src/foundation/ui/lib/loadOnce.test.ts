import assert from "node:assert/strict";
import { test } from "vitest";
import { loadOnce } from "./loadOnce";

test("読み込みは 1 回だけ。失敗は覚えず、次に頼まれたときに読み直す", async () => {
  let calls = 0;
  const get = loadOnce(async () => {
    calls++;
    if (calls === 1) throw new Error("読めません");
    return calls;
  });
  const [a, b] = await Promise.allSettled([get(), get()]);
  assert.deepEqual([a.status, b.status, calls], ["rejected", "rejected", 1]);
  assert.deepEqual([await get(), await get(), calls], [2, 2, 2]);
});
