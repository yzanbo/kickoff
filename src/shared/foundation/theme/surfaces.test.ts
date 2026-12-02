import assert from "node:assert/strict";
import { test } from "vitest";
import { fillOver, THEME_FILLS, THEME_SURFACES } from "./surfaces";

test("重ねを面に重ねた色: 文字の色を割合だけ混ぜた不透明な色", () => {
  // ダークの地 #141818 に文字 #f5f7f7 を 6% 重ねる: 赤は 20 + (245 − 20) × 0.06 = 33.5 → 34（0x22）、緑・青は 24 + (247 − 24) × 0.06 = 37.4 → 37（0x25）
  assert.equal(fillOver("dark", "hover", THEME_SURFACES.dark.bg), "#222525");
  // ライトの白に 14.5% 重ねると暗くなる
  assert.equal(fillOver("light", "selected", "#ffffff"), "#dddede");
});

test("重ねを面に重ねた色: 読めない色は面のまま返す", () => {
  assert.equal(fillOver("dark", "subtle", "var(--bg)"), "var(--bg)");
});

test("重ねの割合: うっすら < 乗せ < 選択（どちらのテーマも）", () => {
  for (const fills of Object.values(THEME_FILLS)) assert.ok(fills.subtle < fills.hover && fills.hover < fills.selected);
});
