import assert from "node:assert/strict";
import { test } from "vitest";
import { matchKey } from "./keyCombo";
import { keyInputOf, menuAcceleratorOf } from "./keyNotations";

test("menuAcceleratorOf: アプリのメニューのキーの書き方（修飾キーは ⌃⌥⇧⌘ の順）", () => {
  assert.equal(menuAcceleratorOf("mod+w"), "Command+W");
  assert.equal(menuAcceleratorOf("mod+shift+r"), "Shift+Command+R");
  assert.equal(menuAcceleratorOf("alt+mod+i"), "Alt+Command+I");
  assert.equal(menuAcceleratorOf("ctrl+shift+code:Backquote"), "Control+Shift+`");
  assert.equal(menuAcceleratorOf("mod+code:Backslash"), "Command+\\");
  assert.equal(menuAcceleratorOf("alt+mod+code:KeyT"), "Alt+Command+T");
  assert.equal(menuAcceleratorOf("ctrl+code:Digit3"), "Control+3");
  assert.equal(menuAcceleratorOf("mod++"), "Command+Plus");
  assert.equal(menuAcceleratorOf("mod+["), "Command+[");
  assert.equal(menuAcceleratorOf("mod+ "), "Command+Space");
  assert.equal(menuAcceleratorOf("mod+Enter"), "Command+Return");
  assert.equal(menuAcceleratorOf("ctrl+ArrowUp"), "Control+Up");
  // F1〜F24 は修飾キーがなくても受ける
  assert.equal(menuAcceleratorOf("F5"), "F5");
  assert.equal(menuAcceleratorOf("shift+F12"), "Shift+F12");
});

test("menuAcceleratorOf: 文字の入力を奪うかもしれないキー・書けないキーはメニューに付けない", () => {
  for (const combo of ["j", "shift+j", "alt+code:KeyR", "Enter", "Escape", "ArrowDown", "shift+Tab", "mod+click", "mod+¥"]) assert.equal(menuAcceleratorOf(combo), null, combo);
});

test("keyInputOf: キーの書き方を押したキーの知らせにし、matchKey でその書き方に合う（メニューから戻ってきたキーを渡し直す）", () => {
  const combos = ["mod+k", "shift+mod+t", "alt+mod+code:KeyI", "ctrl+code:Digit3", "mod+[", "mod+{", "mod+code:Backslash", "ctrl+Tab", "ctrl+shift+Tab", "mod+Enter", "F5", "mod++", "mod+ ", "alt+mod+code:Space"];
  for (const combo of combos) assert.ok(matchKey(keyInputOf(combo, true), combo, true), combo);
  // 位置で書いたキーは位置と US 配列で出る文字、文字で書いたキーは文字と US 配列の位置
  assert.deepEqual(keyInputOf("alt+mod+code:KeyI", true), { metaKey: true, ctrlKey: false, altKey: true, shiftKey: false, code: "KeyI", key: "i" });
  assert.deepEqual(keyInputOf("mod+[", true), { metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, key: "[", code: "BracketLeft" });
  assert.deepEqual(keyInputOf("ctrl+shift+code:Backquote", true), { metaKey: false, ctrlKey: true, altKey: false, shiftKey: true, code: "Backquote", key: "`" });
  // Mac 以外は mod が Ctrl
  assert.deepEqual(keyInputOf("mod+k", false), { metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, key: "k", code: "KeyK" });
  assert.ok(matchKey(keyInputOf("mod+k", false), "mod+k", false));
});
