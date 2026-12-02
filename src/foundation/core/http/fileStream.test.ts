import assert from "node:assert/strict";
import { test } from "vitest";
import { parseByteRange } from "./fileStream";

test("parseByteRange: 始まりと終わり・始まりだけ・末尾から N バイト（終わりはファイルの大きさで切る）", () => {
  assert.deepEqual(parseByteRange("bytes=0-99", 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRange("bytes=500-", 1000), { start: 500, end: 999 });
  assert.deepEqual(parseByteRange("bytes=900-5000", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseByteRange("Bytes=3-3", 10), { start: 3, end: 3 });
});

test("parseByteRange: ファイルの外は unsatisfiable（416）", () => {
  assert.equal(parseByteRange("bytes=1000-", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=1000-2000", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=-0", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=0-", 0), "unsatisfiable");
  assert.equal(parseByteRange("bytes=-1", 0), "unsatisfiable");
});

test("parseByteRange: 指定なし・読めない・ほかの単位・複数の範囲・終わりが始まりより前は null（全体を返す）", () => {
  for (const header of [undefined, "", "bytes=", "bytes=-", "items=0-1", "bytes=0-1,5-9", "bytes=a-b", "bytes=9-3"]) {
    assert.equal(parseByteRange(header, 1000), null, String(header));
  }
});
