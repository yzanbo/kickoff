import assert from "node:assert/strict";
import { test } from "vitest";
import { clampIconText, iconTextWidth, isIconText, isNarrowPair } from "./icon";

test("半角は 1、全角・絵文字・幅の曖昧な字は 2 と数える", () => {
  assert.equal(iconTextWidth("K"), 1);
  assert.equal(iconTextWidth("ko"), 2);
  assert.equal(iconTextWidth("ｶﾅ"), 2);
  assert.equal(iconTextWidth("開"), 2);
  assert.equal(iconTextWidth("🚀"), 2);
  assert.equal(iconTextWidth("①"), 2);
  assert.equal(iconTextWidth("α"), 2);
  // 組み合わせた絵文字も見た目の 1 文字
  assert.equal(iconTextWidth("🇯🇵"), 2);
  assert.equal(iconTextWidth("👨‍👩‍👧"), 2);
});

test("アイコンにできるのは全角 1 文字か半角 2 文字まで", () => {
  assert.ok(isIconText("K"));
  assert.ok(isIconText("ko"));
  assert.ok(isIconText("開"));
  assert.ok(isIconText("🇯🇵"));
  assert.ok(!isIconText(""));
  assert.ok(!isIconText("KOK"));
  assert.ok(!isIconText("開K"));
  assert.ok(!isIconText(" K"));
  assert.ok(!isIconText("K "));
});

test("入力は入る分だけ残す", () => {
  assert.equal(clampIconText("kickoff"), "ki");
  assert.equal(clampIconText("開発"), "開");
  assert.equal(clampIconText("K開"), "K");
  assert.equal(clampIconText("  ab"), "ab");
  assert.equal(clampIconText("👨‍👩‍👧x"), "👨‍👩‍👧");
});

test("字を小さくするのは 2 文字のときだけ", () => {
  assert.ok(isNarrowPair("ko"));
  assert.ok(!isNarrowPair("K"));
  assert.ok(!isNarrowPair("開"));
  assert.ok(!isNarrowPair("🇯🇵"));
});
