import assert from "node:assert/strict";
import { test } from "vitest";
import { isRecord, keepKeys, parseRecord, uniqueBy } from "./record";

test("isRecord: 配列でないオブジェクトだけ", () => {
  assert.equal(isRecord({}), true);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord("x"), false);
});

test("parseRecord: 表でなければ undefined、形の合わない項目は捨てる", () => {
  const asText = (v: unknown) => (typeof v === "string" ? v : null);
  assert.deepEqual(parseRecord({ a: "x", b: 1 }, asText), { a: "x" });
  assert.equal(parseRecord([], asText), undefined);
  assert.equal(parseRecord(null, asText), undefined);
});

test("keepKeys: 残すキーの項目だけにし、全部残るなら同じ表", () => {
  const table = { a: 1, b: 2 };
  assert.equal(keepKeys(table, new Set(["a", "b", "c"])), table);
  assert.deepEqual(keepKeys(table, new Set(["b"])), { b: 2 });
  assert.deepEqual(keepKeys(table, new Set()), {});
});

test("uniqueBy: 鍵が同じものは先にあるほうだけを、並びのまま残す", () => {
  const items = [
    { key: "a", at: 1 },
    { key: "b", at: 2 },
    { key: "a", at: 3 },
    { key: "c", at: 4 },
    { key: "b", at: 5 },
  ];
  assert.deepEqual(
    uniqueBy(items, (i) => i.key).map((i) => i.at),
    [1, 2, 4],
  );
  assert.deepEqual(uniqueBy([3, 1, 3, 2, 1], (n) => n), [3, 1, 2]);
  // 数の 1 と文字の "1" は別の鍵
  assert.deepEqual(uniqueBy([1, "1", 1], (v) => v), [1, "1"]);
  assert.deepEqual(uniqueBy([], (n: number) => n), []);
});

test("uniqueBy: 配列でない一覧（Iterable）も読む", () => {
  function* names() {
    yield "x";
    yield "y";
    yield "x";
  }
  assert.deepEqual(uniqueBy(names(), (name) => name), ["x", "y"]);
});
