import assert from "node:assert/strict";
import { test } from "vitest";
import { FEW_SIZE, grownSize, SECTION_FEW, SECTION_MORE, SECTION_PAGE, sectionSlice, viewQueryOf } from "./sectionModel";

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

test("grownSize: もっと見る → 20 件、すべて表示 → 20 件の下に 1 回分、描き足すたびに 1 回分ずつ", () => {
  assert.deepEqual(grownSize(FEW_SIZE), { kind: "more" });
  assert.deepEqual(grownSize({ kind: "more" }), { kind: "all", shown: SECTION_MORE + SECTION_PAGE });
  assert.deepEqual(grownSize({ kind: "all", shown: 120 }), { kind: "all", shown: 120 + SECTION_PAGE });
});
