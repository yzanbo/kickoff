import assert from "node:assert/strict";
import { test } from "vitest";
import { cascadeFrom, centerIn, clampInto, displayAreaFor, fitRect, fitSize, placeIn } from "./windowPlacement";

/** MacBook の画面ほど（メニューバー 25px と下の Dock を除いた作業領域） */
const laptop = { x: 0, y: 25, width: 1440, height: 805 };
/** 左に置いた外付けの画面（主の画面の左なので x が負） */
const leftMonitor = { x: -1920, y: 0, width: 1920, height: 1055 };
const min = { width: 320, height: 320 };

test("clampInto は範囲に収め、範囲が逆になるほど狭ければ min を選ぶ", () => {
  assert.equal(clampInto(5, 0, 10), 5);
  assert.equal(clampInto(-3, 0, 10), 0);
  assert.equal(clampInto(42, 0, 10), 10);
  assert.equal(clampInto(42, 10, 0), 10);
});

test("大きさは作業領域まで縮め、最小より小さくはしない", () => {
  assert.deepEqual(fitSize({ width: 1200, height: 820 }, laptop, min), { width: 1200, height: 805 });
  assert.deepEqual(fitSize({ width: 2000, height: 600 }, laptop, min), { width: 1440, height: 600 });
  assert.deepEqual(fitSize({ width: 1200, height: 820 }, { x: 0, y: 0, width: 300, height: 200 }, min), { width: 320, height: 320 });
});

test("収まる位置と大きさはそのまま使う", () => {
  assert.deepEqual(fitRect({ x: 100, y: 60, width: 800, height: 600 }, laptop, min), { x: 100, y: 60, width: 800, height: 600 });
});

test("はみ出す分だけずらし、大きすぎれば縮めてから左上に寄せる", () => {
  assert.deepEqual(fitRect({ x: 1000, y: 500, width: 800, height: 600 }, laptop, min), { x: 640, y: 230, width: 800, height: 600 });
  assert.deepEqual(fitRect({ x: -50, y: 0, width: 800, height: 600 }, laptop, min), { x: 0, y: 25, width: 800, height: 600 });
  assert.deepEqual(fitRect({ x: 300, y: 100, width: 1600, height: 900 }, laptop, min), { x: 0, y: 25, width: 1440, height: 805 });
});

test("負の位置の画面でも、その作業領域の中に収める", () => {
  assert.deepEqual(fitRect({ x: -400, y: 900, width: 1200, height: 820 }, leftMonitor, min), { x: -1200, y: 235, width: 1200, height: 820 });
});

test("最小も入らない狭い作業領域では、左上をそろえてはみ出す分を右と下に出す", () => {
  const tiny = { x: 10, y: 20, width: 300, height: 200 };
  assert.deepEqual(fitRect({ x: 500, y: 500, width: 800, height: 600 }, tiny, min), { x: 10, y: 20, width: 320, height: 320 });
});

test("位置がなければ、収めた大きさで作業領域の真ん中に置く", () => {
  assert.deepEqual(centerIn({ width: 1200, height: 820 }, laptop, min), { x: 120, y: 25, width: 1200, height: 805 });
  assert.deepEqual(placeIn({ width: 640, height: 480 }, leftMonitor, min), { x: -1280, y: 288, width: 640, height: 480 });
});

test("位置があれば、真ん中に寄せずにその位置から収める", () => {
  assert.deepEqual(placeIn({ x: 1300, y: 40, width: 1000, height: 600 }, laptop, min), { x: 440, y: 40, width: 1000, height: 600 });
});

test("小数の位置と大きさは整数に丸める（Electron は整数しか受けない）", () => {
  assert.deepEqual(fitRect({ x: 10.4, y: 30.6, width: 500.5, height: 400.2 }, laptop, min), { x: 10, y: 31, width: 501, height: 400 });
});

test("覚えた位置の画面は、いちばん重なる画面を選ぶ（2 つにまたがるときは広く重なるほう）", () => {
  assert.equal(displayAreaFor({ x: 100, y: 100, width: 800, height: 600 }, [leftMonitor, laptop]), laptop);
  assert.equal(displayAreaFor({ x: -1000, y: 100, width: 800, height: 600 }, [leftMonitor, laptop]), leftMonitor);
  assert.equal(displayAreaFor({ x: -300, y: 100, width: 800, height: 600 }, [leftMonitor, laptop]), laptop);
});

test("どの画面にも重ならなければ（外付けの画面を外した）、いちばん近い画面を選んで収める", () => {
  const onRemovedMonitor = { x: 1800, y: 200, width: 1200, height: 820 };
  const area = displayAreaFor(onRemovedMonitor, [laptop]);
  assert.equal(area, laptop);
  assert.deepEqual(placeIn(onRemovedMonitor, laptop, min), { x: 240, y: 25, width: 1200, height: 805 });
  assert.equal(displayAreaFor({ x: -2600, y: 50, width: 400, height: 300 }, [laptop, leftMonitor]), leftMonitor);
});

test("画面がなければ選ばない", () => {
  assert.equal(displayAreaFor({ x: 0, y: 0, width: 100, height: 100 }, []), undefined);
});

test("cascadeFrom は同じ大きさで右下へずらし、画面の端では placeIn が収める", () => {
  const first = { x: 100, y: 60, width: 1160, height: 700 };
  const second = cascadeFrom(first);
  assert.deepEqual(second, { x: 124, y: 84, width: 1160, height: 700 });
  assert.deepEqual(cascadeFrom(second), { x: 148, y: 108, width: 1160, height: 700 });
  assert.deepEqual(placeIn(cascadeFrom({ x: 280, y: 130, width: 1160, height: 700 }), laptop, min), { x: 280, y: 130, width: 1160, height: 700 });
});
