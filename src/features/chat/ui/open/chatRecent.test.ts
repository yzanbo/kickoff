import assert from "node:assert/strict";
import { test } from "vitest";
import { chatRecent } from "./chatRecent";

test("チャットの最近開いたものはプロジェクトを持たない（ほかのプロジェクトへ移しても同じものを指す）", () => {
  assert.deepEqual(chatRecent({ id: 7 }), { kind: "chat", id: "7", projectId: null });
});
