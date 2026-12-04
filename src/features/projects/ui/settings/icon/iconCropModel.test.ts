import { test } from "vitest";
import assert from "node:assert/strict";
import { clampCrop, fitSide, initialCrop, panCrop, restoredCrop, stageLayout, zoomCrop, zoomOf } from "./iconCropModel";

const wide = { width: 400, height: 200 };

test("初めの範囲は真ん中の、短い辺いっぱいの正方形", () => {
  assert.deepEqual(initialCrop(wide), { x: 100, y: 0, size: 200 });
  assert.equal(zoomOf(initialCrop(wide), wide), 1);
});

test("長い辺を上限に収め、小さい画像はそのまま", () => {
  assert.deepEqual(fitSide({ width: 4000, height: 1000 }, 1024), { width: 1024, height: 256 });
  assert.deepEqual(fitSide({ width: 300, height: 100 }, 1024), { width: 300, height: 100 });
});

test("範囲は画像からはみ出さず、短い辺より大きく・拡大の上限より小さくならない", () => {
  assert.deepEqual(clampCrop({ x: -50, y: 300, size: 999 }, wide), { x: 0, y: 0, size: 200 });
  assert.equal(clampCrop({ x: 0, y: 0, size: 1 }, wide).size, 25);
});

test("拡大は寄せた点を枠の同じ位置に残す", () => {
  const crop = zoomCrop(initialCrop(wide), wide, 2);
  assert.deepEqual(crop, { x: 150, y: 50, size: 100 });
  // 左上を中心に寄せると、左上がそのまま残る
  assert.deepEqual(zoomCrop(initialCrop(wide), wide, 2, { x: 0, y: 0 }), { x: 100, y: 0, size: 100 });
  // 上限を超えた拡大は上限で止める
  assert.equal(zoomOf(zoomCrop(crop, wide, 50), wide), 8);
});

test("つかんで動かすと、画像を動かした向きと逆に範囲が動く（枠の px を画像の px に直す）", () => {
  const crop = { x: 150, y: 50, size: 100 };
  assert.deepEqual(panCrop(crop, wide, 50, 0, 200), { x: 125, y: 50, size: 100 });
  // 端より先には動かない
  assert.deepEqual(panCrop(crop, wide, -10_000, 10_000, 200), { x: 300, y: 0, size: 100 });
});

test("枠に描く位置は、範囲がちょうど枠いっぱいになる", () => {
  assert.deepEqual(stageLayout({ x: 150, y: 50, size: 100 }, wide, 200), { left: -300, top: -100, width: 800, height: 400 });
});

test("保存した範囲がなければ初めの範囲、あれば画像に収め直す", () => {
  assert.deepEqual(restoredCrop(null, wide), initialCrop(wide));
  assert.deepEqual(restoredCrop({ x: 350, y: 0, size: 100 }, wide), { x: 300, y: 0, size: 100 });
});
