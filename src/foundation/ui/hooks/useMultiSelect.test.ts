import assert from "node:assert/strict";
import { test } from "vitest";
import { addKeys, keepAlive, rangeOf, removeKeys } from "./useMultiSelect";

const order = ["a", "b", "c", "d", "e"];

test("rangeOf: 起点から押したものまで（どちら向きでも並びの順）", () => {
  assert.deepEqual(rangeOf(order, "b", "d"), ["b", "c", "d"]);
  assert.deepEqual(rangeOf(order, "d", "b"), ["b", "c", "d"]);
  assert.deepEqual(rangeOf(order, "c", "c"), ["c"]);
});

test("rangeOf: 起点がない・並びに見つからなければ、押したものだけ", () => {
  assert.deepEqual(rangeOf(order, null, "c"), ["c"]);
  assert.deepEqual(rangeOf(order, "x", "c"), ["c"]);
  assert.deepEqual(rangeOf(order, "a", "x"), ["x"]);
});

test("addKeys: 選んでいるものに足す（減らさず、重ねない）", () => {
  assert.deepEqual(addKeys(["a", "e"], ["b", "c"]), ["a", "e", "b", "c"]);
  assert.deepEqual(addKeys(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
});

test("keepAlive: いまない項目を外す（外すものがなければ同じ配列のまま）", () => {
  const picked = ["a", "c", "e"];
  assert.equal(keepAlive(picked, new Set(order)), picked);
  assert.deepEqual(keepAlive(picked, new Set(["a", "b", "e"])), ["a", "e"]);
  assert.deepEqual(keepAlive(picked, new Set<string>()), []);
});

test("removeKeys: 渡した項目だけを外す（外すものがなければ同じ配列のまま）", () => {
  const picked = ["a", "c", "e"];
  assert.deepEqual(removeKeys(picked, new Set(["c", "d"])), ["a", "e"]);
  assert.equal(removeKeys(picked, new Set(["b", "d"])), picked);
});

test("rangeOf: 同じ項目が 2 か所に並ぶときは、押した所の位置で範囲を決める", () => {
  // 上に要対応の c・a、下の一覧に a〜e（a と c が 2 回出る）
  const twice = ["c", "a", "a", "b", "c", "d", "e"];
  assert.deepEqual(rangeOf(twice, "d", "c", { to: 4 }), ["c", "d"]);
  assert.deepEqual(rangeOf(twice, "c", "e", { from: 4 }), ["c", "d", "e"]);
  // 位置を渡さなければ最初の位置
  assert.deepEqual(rangeOf(twice, "d", "c"), ["c", "a", "a", "b", "c", "d"]);
});

test("rangeOf: 渡した位置がその項目でなければ（並びが変わった）、最初の位置を使う", () => {
  const twice = ["c", "a", "b", "c"];
  assert.deepEqual(rangeOf(twice, "b", "c", { to: 1 }), ["c", "a", "b"]);
  assert.deepEqual(rangeOf(twice, "b", "c", { to: 9 }), ["c", "a", "b"]);
});
