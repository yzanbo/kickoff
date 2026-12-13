// AI の画面を開くツールが「タスク」の画面の 1 件を指す番号の読み方
import assert from "node:assert/strict";
import { test } from "vitest";
import { taskNumberIn } from "./paletteItems";

test("taskNumberIn: 「63」「#63」「0063」と、番号で始まるフォルダ名を読む。0・数でないものは null", () => {
  for (const given of ["63", " #63 ", "0063", "0063_⌘K で探す"]) assert.equal(taskNumberIn(given), 63);
  for (const bad of ["", "0", "0000", "abc", "63a", "タスク 63"]) assert.equal(taskNumberIn(bad), null);
});
