import assert from "node:assert/strict";
import { test } from "vitest";
import { matchKey } from "./keyCombo";
import { ariaKeyOf, ariaKeysOf, keyInputOf, menuAcceleratorOf, samePress } from "./keyNotations";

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

test("ariaKeyOf: 読み上げの書き方は修飾キーが先（⌃⌥⇧⌘ の順）で、押すキーで書く", () => {
  const rows: [string, string][] = [
    ["mod+w", "Meta+W"],
    ["shift+mod+t", "Shift+Meta+T"],
    ["mod+shift+a", "Shift+Meta+A"],
    ["alt+mod+code:KeyB", "Alt+Meta+B"],
    ["ctrl+code:Backquote", "Control+`"],
    ["ctrl+shift+code:Backquote", "Control+Shift+`"],
    ["mod+code:Backslash", "Meta+\\"],
    ["mod+shift+code:Period", "Shift+Meta+."],
    ["ctrl+code:Digit3", "Control+3"],
    ["code:Digit1", "1"],
    ["mod+[", "Meta+["],
    // ⇧ で出る記号は ⇧ と元のキー（US 配列）
    ["mod+}", "Shift+Meta+]"],
    ["mod+?", "Shift+Meta+/"],
    // Space と + は名前
    [" ", "Space"],
    ["mod+shift+code:Space", "Shift+Meta+Space"],
    ["mod++", "Meta+Plus"],
    ["Enter", "Enter"],
    ["mod+Enter", "Meta+Enter"],
    ["shift+Tab", "Shift+Tab"],
    ["mod+alt+ArrowUp", "Alt+Meta+ArrowUp"],
    ["Escape", "Escape"],
    ["F2", "F2"],
    ["ctrl+r", "Control+R"],
  ];
  for (const [combo, aria] of rows) assert.equal(ariaKeyOf(combo, true), aria, combo);
});

test("ariaKeyOf: クリックなど押すキーでない操作・書けないキーは null。Mac 以外は mod も Control", () => {
  for (const combo of ["mod+click", "shift+click", "ctrl+wheel", "alt+drag", "mod+code:IntlYen"]) assert.equal(ariaKeyOf(combo, true), null, combo);
  assert.equal(ariaKeyOf("mod+k", false), "Control+K");
  assert.equal(ariaKeyOf("mod+ctrl+k", false), "Control+K");
});

test("ariaKeysOf: 項目のキー全部を空白でつなぎ、書けるキーがなければ null", () => {
  assert.equal(ariaKeysOf(["mod+n", "mod+t"], true), "Meta+N Meta+T");
  assert.equal(ariaKeysOf(["mod++", "mod+=", "mod+;"], true), "Meta+Plus Meta+= Meta+;");
  assert.equal(ariaKeysOf(["mod+click"], true), null);
  assert.equal(ariaKeysOf([], true), null);
});

test("samePress: 書き方だけが違う同じ押し方は同じキー（押したキーの書き方と宣言の書き方）。押し方が違えば別のキー", () => {
  assert.equal(samePress("ctrl+3", "ctrl+code:Digit3", true), true);
  assert.equal(samePress("alt+mod+t", "mod+alt+code:KeyT", true), true);
  assert.equal(samePress("ctrl+`", "ctrl+code:Backquote", true), true);
  // ⇧ で出る記号は、⇧ と元のキー（US 配列）
  assert.equal(samePress("mod+>", "shift+mod+code:Period", true), true);
  assert.equal(samePress("mod+#", "shift+mod+code:Digit3", true), true);
  assert.equal(samePress("mod+.", "shift+mod+code:Period", true), false);
  assert.equal(samePress("mod+=", "mod++", true), false);
  assert.equal(samePress("mod+k", "ctrl+k", true), false);
  // 押すキーで書けない書き方は、書き方で比べる
  assert.equal(samePress("mod+click", "shift+click", true), false);
  assert.equal(samePress("mod+click", "mod+click", true), true);
});
