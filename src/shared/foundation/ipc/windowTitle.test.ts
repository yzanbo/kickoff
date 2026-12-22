import assert from "node:assert/strict";
import { test } from "vitest";
import { fitWindowTitle, WINDOW_TITLE_MAX } from "./windowTitle";

test("fitWindowTitle: 上限より長い名前だけを、上限ちょうどに詰める", () => {
  assert.equal(fitWindowTitle("a".repeat(WINDOW_TITLE_MAX)), "a".repeat(WINDOW_TITLE_MAX));
  assert.equal(fitWindowTitle("a".repeat(WINDOW_TITLE_MAX + 1)), `${"a".repeat(WINDOW_TITLE_MAX - 1)}…`);
});
