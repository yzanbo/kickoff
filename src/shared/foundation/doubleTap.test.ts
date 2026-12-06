import assert from "node:assert/strict";
import { test } from "vitest";
import { createDoubleTap, pointerTapKey, type TapKey } from "./doubleTap";

/** 知らせを順に渡し、知らせが返った位置と修飾キー */
function feed(keys: readonly TapKey[], mac = true): string[] {
  const tap = createDoubleTap(mac);
  return keys.flatMap((key, i) => {
    const mod = tap(key);
    return mod ? [`${i}:${mod}`] : [];
  });
}
const down = (key: string, time: number, extra: Partial<TapKey> = {}): TapKey => ({ type: "down", key, time, ...extra });
const up = (key: string, time: number): TapKey => ({ type: "up", key, time });

test("createDoubleTap: 押す・離すを 2 回、どの間も 0.3 秒以内なら、2 回目に離したときに知らせる", () => {
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 80), down("Shift", 200), up("Shift", 300)]), ["3:shift"]);
  assert.deepEqual(feed([down("Meta", 0), up("Meta", 50), down("Meta", 100), up("Meta", 150)]), ["3:mod"]);
  // 2 回目に押した時点ではまだ知らせない
  assert.deepEqual(feed([down("Alt", 0), up("Alt", 10), down("Alt", 20)]), []);
});

test("createDoubleTap: 間が 0.3 秒を超えたら数えない（遅い 2 回目は新しい 1 回目として数え直す）", () => {
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 301), down("Shift", 400), up("Shift", 450)]), []);
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 50), down("Shift", 400), up("Shift", 450), down("Shift", 500), up("Shift", 550)]), ["5:shift"]);
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 50), down("Shift", 100), up("Shift", 401)]), []);
});

test("createDoubleTap: 押す前の 0.1 秒以内にほかのキー・間にほかのキーやほかの修飾キーがあれば数えない", () => {
  // 文字を打った直後の ⇧
  assert.deepEqual(feed([down("a", 0), down("Shift", 50), up("Shift", 100), down("Shift", 150), up("Shift", 200)]), []);
  assert.deepEqual(feed([down("a", 0), down("Shift", 150), up("Shift", 200), down("Shift", 250), up("Shift", 300)]), ["4:shift"]);
  // ⇧A の大文字
  assert.deepEqual(feed([down("Shift", 0), down("A", 50), up("Shift", 100), down("Shift", 150), up("Shift", 200)]), []);
  // ⇧⌘ を一緒に押した
  assert.deepEqual(feed([down("Shift", 0), down("Meta", 20), up("Meta", 60), up("Shift", 80), down("Shift", 150), up("Shift", 200)]), []);
  // ⇧ と ⌘ を 1 回ずつ
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 50), down("Meta", 300), up("Meta", 350)]), []);
});

test("createDoubleTap: 変換中・押し続けの繰り返しは数えない。Mac 以外は Ctrl が mod", () => {
  assert.deepEqual(feed([down("Shift", 0, { composing: true }), up("Shift", 50), down("Shift", 100), up("Shift", 150)]), []);
  assert.deepEqual(feed([down("Shift", 0), down("Shift", 30, { repeat: true }), up("Shift", 60), down("Shift", 100), up("Shift", 150)]), ["4:shift"]);
  assert.deepEqual(feed([down("Control", 0), up("Control", 50), down("Control", 100), up("Control", 150)], false), ["3:mod"]);
  assert.deepEqual(feed([down("Meta", 0), up("Meta", 50), down("Meta", 100), up("Meta", 150)], false), []);
});

test("pointerTapKey: 間にクリックがあれば数え直す（⇧クリックを続けて 2 回）", () => {
  assert.deepEqual(feed([down("Shift", 0), up("Shift", 100), pointerTapKey(150), down("Shift", 200), up("Shift", 250)]), []);
});
