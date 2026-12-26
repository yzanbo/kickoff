import assert from "node:assert/strict";
import { test } from "vitest";
import { heldCleanup } from "./heldCleanup";

test("ためている間は流さず、放したときに 1 回だけ流す（頼まれていなくても流す）", async () => {
  let cleaned = 0;
  const cleanup = heldCleanup(async () => void cleaned++);
  await cleanup.run();
  assert.equal(cleaned, 1);
  const release = cleanup.hold();
  await cleanup.run();
  await cleanup.run();
  assert.equal(cleaned, 1);
  await release();
  assert.equal(cleaned, 2);
  await cleanup.hold()();
  assert.equal(cleaned, 3);
});
