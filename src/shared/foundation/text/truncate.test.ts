import assert from "node:assert/strict";
import { test } from "vitest";
import { excerptLine, truncate } from "./truncate";

test("truncate: 上限より長ければ上限で切って「…」を付け、上限までならそのまま", () => {
  assert.equal(truncate("あいうえお", 3), "あいう…");
  assert.equal(truncate("あいう", 3), "あいう");
  assert.equal(truncate("", 3), "");
});

test("excerptLine: 改行・続いた空白を 1 つにまとめて前後を詰め、上限より長ければ切る", () => {
  assert.equal(excerptLine("  原因は\n\n zod の  版の差 ", 20), "原因は zod の 版の差");
  assert.equal(excerptLine("あい\nうえお", 3), "あい …");
  assert.equal(excerptLine(" \n ", 3), "");
});
