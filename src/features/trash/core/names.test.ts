import { test } from "vitest";
import assert from "node:assert/strict";
import { isTrashId } from "./names";

test("isTrashId: uuid の小文字だけ", () => {
  assert.ok(isTrashId("0b7f6a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b"));
  assert.ok(!isTrashId("0B7F6A2E-1C3D-4E5F-8A9B-0C1D2E3F4A5B"));
  assert.ok(!isTrashId("../etc"));
});
