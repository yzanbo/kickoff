import assert from "node:assert/strict";
import { test } from "vitest";
import { limiter } from "./allChanges";

test("limiter: 同時に流すのは limit 個までで、空いたら待たせた順に流す（失敗しても枠を空ける）", async () => {
  const run = limiter(2);
  let active = 0;
  let peak = 0;
  const started: number[] = [];
  const gates = new Map<number, () => void>();
  const job = (n: number, fail = false) =>
    run(async () => {
      started.push(n);
      active++;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => gates.set(n, resolve));
      active--;
      if (fail) throw new Error(`失敗 ${n}`);
      return n;
    });
  const results = [job(1, true), job(2), job(3), job(4)].map((p) => p.catch((e: Error) => e.message));
  // 枠が埋まるまで流し、空くのを待たせる
  await Promise.resolve();
  assert.deepEqual(started, [1, 2]);
  for (const n of [1, 2, 3, 4]) {
    while (!gates.has(n)) await Promise.resolve();
    gates.get(n)!();
  }
  assert.deepEqual(await Promise.all(results), ["失敗 1", 2, 3, 4]);
  assert.deepEqual(started, [1, 2, 3, 4]);
  assert.equal(peak, 2);
});
