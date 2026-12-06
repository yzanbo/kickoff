import assert from "node:assert/strict";
import { test } from "vitest";
import { keyWaitMessage } from "./keyWaitHint";

test("keyWaitMessage: 押した 1 つ目を記号で出し、Esc でやめられることを添える", () => {
  assert.equal(keyWaitMessage("mod+k", true), "⌘K が押されました。次のキーを待っています（Esc でやめる）");
  assert.equal(keyWaitMessage("mod+k", false), "Ctrl+K が押されました。次のキーを待っています（Esc でやめる）");
});
