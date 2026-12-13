import assert from "node:assert/strict";
import { test } from "vitest";
import { trashItemRecentRef } from "./trashPaletteModel";

test("trashItemRecentRef: id はゴミ箱の ID のまま（: があってもそのまま）で、プロジェクトは自分の欄に持つ", () => {
  assert.deepEqual(trashItemRecentRef(4, "20261213-ab:cd"), { kind: "trashItem", id: "20261213-ab:cd", projectId: 4 });
});
