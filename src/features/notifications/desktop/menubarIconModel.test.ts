import assert from "node:assert/strict";
import { test } from "vitest";
import { menubarIcon, MENUBAR_ICON_PT } from "./menubarIconModel";

const NONE = { running: 0, unread: 0, needs_input: 0 };

/** pt の位置の画素（B・G・R・A） */
function pixel(bitmap: ReturnType<typeof menubarIcon>, xPt: number, yPt: number): number[] {
  const x = Math.floor(xPt * bitmap.scaleFactor);
  const y = Math.floor(yPt * bitmap.scaleFactor);
  const i = (y * bitmap.width + x) * 4;
  return [...bitmap.bgra.slice(i, i + 4)];
}

test("menubarIcon: 18pt × 倍率の大きさ。点がなければテンプレート画像（黒で描き、明るさは macOS が合わせる）", () => {
  const bitmap = menubarIcon({ counts: NONE, update: false, dark: true, scaleFactor: 2 });
  assert.deepEqual([bitmap.width, bitmap.height, bitmap.template, bitmap.bgra.length], [MENUBAR_ICON_PT * 2, MENUBAR_ICON_PT * 2, true, 36 * 36 * 4]);
  // 隅は透明、K の縦の線の真ん中は塗る
  assert.deepEqual(pixel(bitmap, 0.2, 0.2), [0, 0, 0, 0]);
  assert.equal(Math.max(...[...Array(36).keys()].map((x) => pixel(bitmap, x / 2, 9)[3])), 255);
});

test("menubarIcon: 0 でない状態だけ隅に点（左上 = 作業中・右上 = 未読・左下 = 回答待ち）。色はメニューバーの明るさで選び、K は白黒", () => {
  const dark = menubarIcon({ counts: { running: 1, unread: 0, needs_input: 3 }, update: false, dark: true, scaleFactor: 2 });
  assert.equal(dark.template, false);
  assert.deepEqual(pixel(dark, 2.6, 2.6), [0xee, 0xac, 0x65, 255]);
  assert.deepEqual(pixel(dark, 2.6, 15.4), [0x2f, 0x96, 0xe4, 255]);
  // 未読は 0 なので右上に点はない
  assert.notDeepEqual(pixel(dark, 15.4, 2.6).slice(0, 3), [0x6d, 0xc6, 0x45]);
  const light = menubarIcon({ counts: { running: 0, unread: 1, needs_input: 0 }, update: false, dark: false, scaleFactor: 2 });
  assert.deepEqual(pixel(light, 15.4, 2.6), [0x49, 0x9d, 0x0c, 255]);
  // 点があるときの K は、暗いメニューバーでは白・明るいメニューバーでは黒
  const opaque = (b: ReturnType<typeof menubarIcon>) => [...Array(36 * 36).keys()].map((i) => [...b.bgra.slice(i * 4, i * 4 + 4)]).filter((p) => p[3] === 255);
  assert.ok(opaque(dark).some((p) => p.join() === "255,255,255,255"));
  assert.ok(opaque(light).some((p) => p.join() === "0,0,0,255"));
});

test("menubarIcon: 新しい版があれば右下に印（丸の周りを切り抜き、丸から下向きの矢印を抜く）。点がなければテンプレートのまま", () => {
  const bitmap = menubarIcon({ counts: NONE, update: true, dark: true, scaleFactor: 2 });
  assert.equal(bitmap.template, true);
  // 丸の中（矢印の外）は塗り、矢印の軸は抜く、丸と切り抜きのあいだはすき間
  assert.equal(pixel(bitmap, 16.5, 13)[3], 255);
  assert.equal(pixel(bitmap, 13, 12.5)[3], 0);
  assert.equal(pixel(bitmap, 13 - 5.6, 13)[3], 0);
});
