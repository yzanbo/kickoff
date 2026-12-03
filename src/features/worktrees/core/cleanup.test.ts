import assert from "node:assert/strict";
import { test } from "vitest";
import { byPercent } from "./cleanup";

test("割合は 1% 刻みに間引き、0〜1 の外は端にそろえる", () => {
  const seen: number[] = [];
  const report = byPercent((ratio) => seen.push(ratio));
  for (const ratio of [-0.5, 0, 0.004, 0.01, 0.015, 0.5, 0.999, 1, 1.2]) report(ratio);
  assert.deepEqual(seen, [0, 0.01, 0.5, 0.99, 1]);
});
