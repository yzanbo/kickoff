import assert from "node:assert/strict";
import { test } from "vitest";
import { consumeKey, hasAppModifier, heldMetaOf, isComposing, isFocusRingKey, type KeyInput } from "./keys";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("isComposing: 変換中の印（React の nativeEvent・DOM の isComposing・keyCode 229）のどれかがあれば変換中", () => {
  assert.equal(isComposing(key("Enter")), false);
  assert.equal(isComposing(key("Enter", { nativeEvent: { isComposing: true } })), true);
  assert.equal(isComposing(key("Enter", { isComposing: true })), true);
  // 変換を確定する Enter で isComposing を立てない環境
  assert.equal(isComposing(key("Enter", { keyCode: 229, nativeEvent: { isComposing: false } })), true);
});

test("heldMetaOf: ⌘ だけ・⌘⇧ を見分け、⌘ を押していない・Ctrl / Option も押しているときは null", () => {
  assert.equal(heldMetaOf(key("Meta", { metaKey: true })), "meta");
  assert.equal(heldMetaOf(key("Shift", { metaKey: true, shiftKey: true })), "meta-shift");
  assert.equal(heldMetaOf(key("Shift", { shiftKey: true })), null);
  assert.equal(heldMetaOf(key("Meta", { metaKey: true, altKey: true })), null);
});

test("hasAppModifier: Mac は ⌘ だけ（⌃K などの Control は入力欄の編集に残す）、ほかは Ctrl だけ", () => {
  assert.equal(hasAppModifier(key("k", { metaKey: true }), true), true);
  assert.equal(hasAppModifier(key("k", { ctrlKey: true }), true), false);
  assert.equal(hasAppModifier(key("k", { metaKey: true, ctrlKey: true }), true), false);
  assert.equal(hasAppModifier(key("k", { ctrlKey: true }), false), true);
  assert.equal(hasAppModifier(key("k", { metaKey: true }), false), false);
});

test("isFocusRingKey: 修飾キーだけ・⌘ / ⌃ / ⌥ のショートカットではピントの枠を出さず、Tab・矢印・文字（Shift 付きも）では出す", () => {
  for (const k of ["Shift", "Meta", "Control", "Alt", "CapsLock"]) assert.equal(isFocusRingKey(key(k, { shiftKey: k === "Shift", metaKey: k === "Meta", ctrlKey: k === "Control", altKey: k === "Alt" })), false, k);
  assert.equal(isFocusRingKey(key("k", { metaKey: true })), false);
  assert.equal(isFocusRingKey(key("Tab", { ctrlKey: true })), false);
  assert.equal(isFocusRingKey(key("ArrowDown", { altKey: true })), false);
  assert.equal(isFocusRingKey(key("Tab")), true);
  assert.equal(isFocusRingKey(key("Tab", { shiftKey: true })), true);
  assert.equal(isFocusRingKey(key("ArrowDown")), true);
  assert.equal(isFocusRingKey(key("A", { shiftKey: true })), true);
});

test("consumeKey: 既定の動き（<dialog> の Esc など）とほかの受け手を止め、immediate なら元の知らせの同じ所の受け手も止める", () => {
  const calls: string[] = [];
  const event = () => ({
    preventDefault: () => calls.push("default"),
    stopPropagation: () => calls.push("propagation"),
    nativeEvent: { stopImmediatePropagation: () => calls.push("immediate") },
  });
  consumeKey(event());
  assert.deepEqual(calls, ["default", "propagation"]);
  calls.length = 0;
  consumeKey(event(), { immediate: true });
  assert.deepEqual(calls, ["default", "propagation", "immediate"]);
});
