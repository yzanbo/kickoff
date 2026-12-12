import assert from "node:assert/strict";
import { test } from "vitest";
import { FEW_SIZE, grownSize, SECTION_FEW, SECTION_MORE, SECTION_PAGE, sectionLimit, sectionSlice, viewQueryOf } from "./sectionModel";

test("viewQueryOf: 前後の空白を除いて 2 文字以上のときだけ探す（日本語の 1 文字も 1 と数える）", () => {
  assert.equal(viewQueryOf("a"), "");
  assert.equal(viewQueryOf(" a "), "");
  assert.equal(viewQueryOf("変"), "");
  assert.equal(viewQueryOf("lo"), "lo");
  assert.equal(viewQueryOf("変更"), "変更");
  assert.equal(viewQueryOf("🎉"), "");
});

test("sectionSlice: 3 件 → もっと見る、20 件 → すべて表示、全部は描いている数の下に描き足す行", () => {
  assert.deepEqual(sectionSlice(0, FEW_SIZE), { shown: 0, expand: null, rest: 0 });
  assert.deepEqual(sectionSlice(SECTION_FEW, FEW_SIZE), { shown: 3, expand: null, rest: 0 });
  assert.deepEqual(sectionSlice(150, FEW_SIZE), { shown: 3, expand: "more", rest: 147 });
  assert.deepEqual(sectionSlice(15, { kind: "more" }), { shown: 15, expand: null, rest: 0 });
  assert.deepEqual(sectionSlice(150, { kind: "more" }), { shown: SECTION_MORE, expand: "all", rest: 130 });
  assert.deepEqual(sectionSlice(150, { kind: "all", shown: 120 }), { shown: 120, expand: "grow", rest: 30 });
  assert.deepEqual(sectionSlice(110, { kind: "all", shown: 120 }), { shown: 110, expand: null, rest: 0 });
});

test("sectionSlice: まだ読んでいない続きがあれば、読んだ行が尽きても下の行を出す（3 件より少なければすべて表示。数が分からなければ null）", () => {
  assert.deepEqual(sectionSlice(2, FEW_SIZE, 40), { shown: 2, expand: "all", rest: 40 });
  assert.deepEqual(sectionSlice(5, FEW_SIZE, 40), { shown: 3, expand: "more", rest: 42 });
  assert.deepEqual(sectionSlice(5, FEW_SIZE, null), { shown: 3, expand: "more", rest: null });
  assert.deepEqual(sectionSlice(5, { kind: "more" }, null), { shown: 5, expand: "all", rest: null });
  assert.deepEqual(sectionSlice(50, { kind: "all", shown: 120 }, 950), { shown: 50, expand: "grow", rest: 950 });
  assert.deepEqual(sectionSlice(0, FEW_SIZE, 10), { shown: 0, expand: "all", rest: 10 });
});

test("grownSize: もっと見る → 20 件、すべて表示 → 20 件の下に 1 回分、描き足すたびに 1 回分ずつ", () => {
  assert.deepEqual(grownSize(FEW_SIZE, "more"), { kind: "more" });
  assert.deepEqual(grownSize({ kind: "more" }, "all"), { kind: "all", shown: SECTION_MORE + SECTION_PAGE });
  assert.deepEqual(grownSize(FEW_SIZE, "all"), { kind: "all", shown: SECTION_MORE + SECTION_PAGE });
  assert.deepEqual(grownSize({ kind: "all", shown: 120 }, "grow"), { kind: "all", shown: 120 + SECTION_PAGE });
});

test("sectionLimit: 節に出す数の上限（続きを持ち主が読む節は、この数まで読み足す）", () => {
  assert.deepEqual([sectionLimit(FEW_SIZE), sectionLimit({ kind: "more" }), sectionLimit({ kind: "all", shown: 220 })], [SECTION_FEW, SECTION_MORE, 220]);
});
