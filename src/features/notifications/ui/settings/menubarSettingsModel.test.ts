import assert from "node:assert/strict";
import { test } from "vitest";
import { toggleMenubarCount } from "./menubarSettingsModel";

test("付け外ししても、作業中・未読・回答待ちの順にそろう", () => {
  assert.deepEqual(toggleMenubarCount(["needs_input"], "running", true), ["running", "needs_input"]);
  assert.deepEqual(toggleMenubarCount(["running", "unread", "needs_input"], "unread", false), ["running", "needs_input"]);
});

test("全部外すと空（アイコンのみ）", () => {
  assert.deepEqual(toggleMenubarCount(["unread"], "unread", false), []);
});
