import assert from "node:assert/strict";
import { test } from "vitest";
import { isRecord, keepKeys, parseRecord } from "./record";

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
