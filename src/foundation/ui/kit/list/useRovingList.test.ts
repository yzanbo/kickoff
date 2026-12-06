import assert from "node:assert/strict";
import { test } from "vitest";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { menuKeys, pickerKeys, tabsKeys } from "@/foundation/ui/kit/keys";
import { rovingStep, stepIndex, stepItem } from "./useRovingList";

test("stepIndex: ↑↓ で 1 つずつ動き、端では回り込む", () => {
  assert.equal(stepIndex(0, 1, 3), 1);
  assert.equal(stepIndex(2, 1, 3), 0);
  assert.equal(stepIndex(1, -1, 3), 0);
  assert.equal(stepIndex(0, -1, 3), 2);
});

test("stepIndex: wrap: false なら端で止まる（途中はふつうに動く）", () => {
  assert.equal(stepIndex(2, 1, 3, false), 2);
  assert.equal(stepIndex(0, -1, 3, false), 0);
  assert.equal(stepIndex(1, 1, 3, false), 2);
  assert.equal(stepIndex(1, -1, 3, false), 0);
  assert.equal(stepIndex(-1, -1, 3, false), 2);
});

test("stepIndex: まだ選んでいなければ、↓ で先頭・↑ で最後", () => {
  assert.equal(stepIndex(-1, 1, 3), 0);
  assert.equal(stepIndex(-1, -1, 3), 2);
  // 候補が減って範囲の外になった位置も、選んでいないのと同じ
  assert.equal(stepIndex(5, 1, 3), 0);
  assert.equal(stepIndex(5, -1, 3), 2);
});

test("stepIndex: 候補が 1 つなら動かず、なければ -1", () => {
  assert.equal(stepIndex(0, 1, 1), 0);
  assert.equal(stepIndex(0, -1, 1), 0);
  assert.equal(stepIndex(0, 1, 0), -1);
});

test("stepItem: 並びで隣へ。端では反対の端へ回る", () => {
  const order = ["a", "b", "c"];
  assert.equal(stepItem(order, "a", 1), "b");
  assert.equal(stepItem(order, "c", 1), "a");
  assert.equal(stepItem(order, "b", -1), "a");
  assert.equal(stepItem(order, "a", -1), "c");
});

test("stepItem: 1 つ・空なら動かない。いまのものが並びになければ端から", () => {
  assert.equal(stepItem(["a"], "a", 1), null);
  assert.equal(stepItem([], null, 1), null);
  assert.equal(stepItem(["a", "b"], null, 1), "a");
  assert.equal(stepItem(["a", "b"], "zzz", -1), "b");
  assert.equal(stepItem(["a"], null, -1), "a");
});

test("rovingStep: 渡した次・前のキーだけで動く（既定はメニュー・候補が ↑↓、横の組が ←→）", () => {
  assert.equal(rovingStep(keyInput("ArrowDown"), menuKeys), 1);
  assert.equal(rovingStep(keyInput("ArrowUp"), menuKeys), -1);
  assert.equal(rovingStep(keyInput("ArrowRight"), menuKeys), null);
  assert.equal(rovingStep(keyInput("ArrowRight"), tabsKeys), 1);
  assert.equal(rovingStep(keyInput("ArrowLeft"), tabsKeys), -1);
  assert.equal(rovingStep(keyInput("ArrowDown"), tabsKeys), null);
  assert.equal(rovingStep(keyInput("ArrowDown"), pickerKeys), 1);
  assert.equal(rovingStep(keyInput("Enter"), pickerKeys), null);
});

test("rovingStep: 修飾キーを添えたキー・日本語入力の変換中のキー（候補を選ぶ ↑↓）では動かない", () => {
  assert.equal(rovingStep(keyInput("ArrowDown", { altKey: true }), menuKeys), null);
  assert.equal(rovingStep(keyInput("ArrowDown", { shiftKey: true }), pickerKeys), null);
  assert.equal(rovingStep(keyInput("ArrowDown", { isComposing: true }), pickerKeys), null);
  assert.equal(rovingStep(keyInput("ArrowUp", { keyCode: 229 }), pickerKeys), null);
});
