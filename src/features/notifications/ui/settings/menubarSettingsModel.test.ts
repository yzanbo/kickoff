import assert from "node:assert/strict";
import { test } from "vitest";
import { toggleMenubarCount } from "./menubarSettingsModel";

test("付け外ししても、作業中・回答待ち・未読の順（隅の読み順）にそろう", () => {
  assert.deepEqual(toggleMenubarCount(["unread"], "running", true), ["running", "unread"]);
  assert.deepEqual(toggleMenubarCount(["unread", "running"], "needs_input", true), ["running", "needs_input", "unread"]);
  // 前の既定の並びで保存した値も、付け外しで今の並びにそろう
  assert.deepEqual(toggleMenubarCount(["running", "unread", "needs_input"], "unread", false), ["running", "needs_input"]);
});

test("全部外すと空（アイコンのみ）", () => {
  assert.deepEqual(toggleMenubarCount(["unread"], "unread", false), []);
});
