import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { pickCurrent } from "./currentProjectModel";

// 並び: 共通 4・alpha 1・beta 2。gamma 3 はしまったプロジェクト（チャットを移せない先）
const common = makeProject(4, { kind: "common" });
const alpha = makeProject(1);
const beta = makeProject(2);
const gamma = makeProject(3, { archived_at: "2026-11-01T00:00:00Z" });

test("pickCurrent: 選んでいるものを出していれば、並びの元が届く前でも保存する。自分で選んだしまったプロジェクトも今のまま保存する", () => {
  assert.deepEqual(pickCurrent([common, alpha, beta], 2, 1, false), { index: 2, save: 2 });
  assert.deepEqual(pickCurrent([alpha, gamma], 3, 1, true), { index: 1, save: 3 });
});

test("pickCurrent: 選んでいるものが並びになければ利用者のプロジェクトの先頭を出し、並びの元がすべて届くまでは保存しない（覚えがないときも）", () => {
  assert.deepEqual(pickCurrent([common, alpha, beta], 9, 1, false), { index: 1, save: undefined });
  assert.deepEqual(pickCurrent([common, alpha, beta], 9, 1, true), { index: 1, save: 1 });
  assert.deepEqual(pickCurrent([common, alpha, beta], undefined, 1, false), { index: 1, save: undefined });
  assert.deepEqual(pickCurrent([common, alpha, beta], undefined, 1, true), { index: 1, save: 1 });
  // 利用者のプロジェクトがなければ共通
  assert.deepEqual(pickCurrent([common], undefined, 4, true), { index: 0, save: 4 });
});

test("pickCurrent: 並びにしまったプロジェクトしかなければ先頭を出すが、自動では保存しない。並びが空なら何も保存しない", () => {
  assert.deepEqual(pickCurrent([gamma], 1, undefined, true), { index: 0, save: undefined });
  assert.deepEqual(pickCurrent([], 1, undefined, true), { index: 0, save: undefined });
});
