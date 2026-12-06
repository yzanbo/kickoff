import { test } from "vitest";
import assert from "node:assert/strict";
import { nearestIndex } from "./refreshKeyModel";

test("ピントのある所と同じ入れ物の奥にあるボタンほど近い", () => {
  // 範囲の中に一覧（list）と詳細（detail）があり、ピントは詳細の本文
  const anchor = ["split", "detail", "body", "p"];
  const candidates = [
    ["split", "list", "head", "refresh"],
    ["split", "detail", "head", "refresh"],
  ];
  assert.equal(nearestIndex(anchor, candidates), 1);
  assert.equal(nearestIndex(["split", "list", "row"], candidates), 0);
});

test("同じ近さなら前のもの（見出しの、範囲全体のボタン）", () => {
  const candidates = [
    ["head", "refresh"],
    ["sections", "a", "refresh"],
    ["sections", "b", "refresh"],
  ];
  assert.equal(nearestIndex(["title"], candidates), 0);
  // 範囲の根そのもの（ピントの要素が消えて、覚えた範囲だけが残ったとき）
  assert.equal(nearestIndex([], candidates), 0);
  // 節の中なら、その節のもの
  assert.equal(nearestIndex(["sections", "b", "row"], candidates), 2);
  // ボタンのない節の中なら、見出しより近い節の並びの、先頭の節のもの
  assert.equal(nearestIndex(["sections", "c"], candidates), 1);
});

test("候補がなければ null", () => {
  assert.equal(nearestIndex(["a"], []), null);
});
