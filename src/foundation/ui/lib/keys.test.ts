import assert from "node:assert/strict";
import { test } from "vitest";
import { FakeElement, FakeTextArea, keyInput, stubTextFields, targetOf } from "@/foundation/ui/testing/keyInput";
import { consumeKey, hasAppModifier, isComposing, isFocusRingKey, isTextField, mayBeShortcut } from "./keys";

test("isComposing: 変換中の印（React の nativeEvent・DOM の isComposing・keyCode 229）のどれかがあれば変換中", () => {
  assert.equal(isComposing(keyInput("Enter")), false);
  assert.equal(isComposing(keyInput("Enter", { nativeEvent: { isComposing: true } })), true);
  assert.equal(isComposing(keyInput("Enter", { isComposing: true })), true);
  // 変換を確定する Enter で isComposing を立てない環境
  assert.equal(isComposing(keyInput("Enter", { keyCode: 229, nativeEvent: { isComposing: false } })), true);
});

test("hasAppModifier: Mac は ⌘ だけ（⌃K などの Control は入力欄の編集に残す）、ほかは Ctrl だけ", () => {
  assert.equal(hasAppModifier(keyInput("k", { metaKey: true }), true), true);
  assert.equal(hasAppModifier(keyInput("k", { ctrlKey: true }), true), false);
  assert.equal(hasAppModifier(keyInput("k", { metaKey: true, ctrlKey: true }), true), false);
  assert.equal(hasAppModifier(keyInput("k", { ctrlKey: true }), false), true);
  assert.equal(hasAppModifier(keyInput("k", { metaKey: true }), false), false);
});

test("isFocusRingKey: 修飾キーだけ・⌘ / ⌃ / ⌥ のショートカットではピントの枠を出さず、Tab・矢印・文字（Shift 付きも）では出す", () => {
  for (const k of ["Shift", "Meta", "Control", "Alt", "CapsLock"]) assert.equal(isFocusRingKey(keyInput(k, { shiftKey: k === "Shift", metaKey: k === "Meta", ctrlKey: k === "Control", altKey: k === "Alt" })), false, k);
  assert.equal(isFocusRingKey(keyInput("k", { metaKey: true })), false);
  assert.equal(isFocusRingKey(keyInput("Tab", { ctrlKey: true })), false);
  assert.equal(isFocusRingKey(keyInput("ArrowDown", { altKey: true })), false);
  assert.equal(isFocusRingKey(keyInput("Tab")), true);
  assert.equal(isFocusRingKey(keyInput("Tab", { shiftKey: true })), true);
  assert.equal(isFocusRingKey(keyInput("ArrowDown")), true);
  assert.equal(isFocusRingKey(keyInput("A", { shiftKey: true })), true);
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

test("isTextField: input・textarea・書ける要素と、EditContext で文字を受ける要素（Monaco）は文字を打つ欄", () => {
  stubTextFields();
  assert.equal(isTextField(targetOf(new FakeElement())), false);
  assert.equal(isTextField(targetOf(new FakeTextArea())), true);
  assert.equal(isTextField(targetOf(Object.assign(new FakeElement(), { isContentEditable: true }))), true);
  assert.equal(isTextField(targetOf(Object.assign(new FakeElement(), { editContext: {} }))), true);
  assert.equal(isTextField(null), false);
});

test("mayBeShortcut: ⌘・⌃・⌥ と一緒に押したキーと F キー（F1〜F24）だけ", () => {
  assert.equal(mayBeShortcut(keyInput("k", { metaKey: true })), true);
  assert.equal(mayBeShortcut(keyInput("Tab", { ctrlKey: true })), true);
  assert.equal(mayBeShortcut(keyInput("˚", { code: "KeyK", altKey: true })), true);
  assert.equal(mayBeShortcut(keyInput("F5")), true);
  assert.equal(mayBeShortcut(keyInput("F24")), true);
  assert.equal(mayBeShortcut(keyInput("k")), false);
  assert.equal(mayBeShortcut(keyInput("K", { shiftKey: true })), false);
  assert.equal(mayBeShortcut(keyInput("Fn")), false);
});
