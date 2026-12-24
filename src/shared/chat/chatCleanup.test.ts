import assert from "node:assert/strict";
import { test } from "vitest";
import { effectiveChatCleanup } from "./chatCleanup";

test("チャットの扱い: 片付けるチャットがなければ、選んでいても「そのまま」", () => {
  assert.equal(effectiveChatCleanup(0, "delete"), "keep");
  assert.equal(effectiveChatCleanup(2, "delete"), "delete");
});
