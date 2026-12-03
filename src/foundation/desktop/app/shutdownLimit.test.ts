import assert from "node:assert/strict";
import { test } from "vitest";
import { LINGERING_SHUTDOWN_MS, SHUTDOWN_MS, shutdownLimitMs } from "./shutdownLimit";

test("終了の上限: 裏の仕事がある間だけ 5 秒から 30 秒に延ばす", () => {
  assert.equal(shutdownLimitMs(0), SHUTDOWN_MS);
  assert.equal(shutdownLimitMs(1), LINGERING_SHUTDOWN_MS);
  assert.deepEqual([SHUTDOWN_MS, LINGERING_SHUTDOWN_MS], [5000, 30_000]);
});
