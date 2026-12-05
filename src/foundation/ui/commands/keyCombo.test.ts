import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { comboOf, keyInputOf, keyLabel, matchKey, menuAcceleratorOf, modifiersLabel, normalizeCombo, sameCombo } from "./keyCombo";

/** キーの知らせ（書いたものだけ押している） */
const key = (k: string, code: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("comboOf: 押したキーを書き方にし、Mac の表示はメニューと同じ ⌃⌥⇧⌘ の順", () => {
  const rows: [KeyInput, string, string][] = [
    [key("k", "KeyK", { metaKey: true }), "mod+k", "⌘K"],
    // ⇧ つきの英字は ⇧ を書き、小文字にそろえる
    [key("U", "KeyU", { metaKey: true, shiftKey: true }), "shift+mod+u", "⇧⌘U"],
    // ⌥ つきは文字が変わるので、キーの位置で書く（⌥⌘T は "†"、⌥E は文字を待つ "Dead"）
    [key("†", "KeyT", { metaKey: true, altKey: true }), "alt+mod+code:KeyT", "⌥⌘T"],
    [key("Dead", "KeyE", { altKey: true, ctrlKey: true }), "ctrl+alt+code:KeyE", "⌃⌥E"],
    [key("/", "Slash", { metaKey: true }), "mod+/", "⌘/"],
    // ⇧ つきの記号は出た文字で書き、⇧ を書かない（判定が記号の ⇧ を問わない。US の ⌘⇧= は "+"）
    [key("?", "Slash", { metaKey: true, shiftKey: true }), "mod+?", "⌘?"],
    [key("+", "Equal", { metaKey: true, shiftKey: true }), "mod++", "⌘+"],
    [key("~", "Backquote", { ctrlKey: true, shiftKey: true }), "ctrl+~", "⌃~"],
    [key("÷", "Slash", { metaKey: true, altKey: true }), "alt+mod+code:Slash", "⌥⌘/"],
    // 数字: ⇧・⌥ つきは位置で書く
    [key("1", "Digit1", { ctrlKey: true }), "ctrl+1", "⌃1"],
    [key("!", "Digit1", { metaKey: true, shiftKey: true }), "shift+mod+code:Digit1", "⇧⌘1"],
    [key("Enter", "Enter"), "Enter", "Enter"],
    [key("Enter", "Enter", { metaKey: true, shiftKey: true }), "shift+mod+Enter", "⇧⌘Enter"],
    [key("Tab", "Tab", { shiftKey: true }), "shift+Tab", "⇧Tab"],
    [key("ArrowUp", "ArrowUp", { metaKey: true, altKey: true }), "alt+mod+ArrowUp", "⌥⌘↑"],
    [key(" ", "Space"), " ", "Space"],
    [key(" ", "Space", { metaKey: true, shiftKey: true }), "shift+mod+ ", "⇧⌘Space"],
    // ⌥Space はノーブレークスペースが出る
    [key(" ", "Space", { altKey: true, metaKey: true }), "alt+mod+code:Space", "⌥⌘Space"],
    [key("F5", "F5", { metaKey: true }), "mod+F5", "⌘F5"],
    [key("j", "KeyJ"), "j", "J"],
  ];
  for (const [e, combo, label] of rows) {
    assert.equal(comboOf(e, true), combo, JSON.stringify(e));
    assert.equal(keyLabel(combo, true), label, combo);
    // 書いたキーは、その知らせに合う
    assert.equal(matchKey(e, combo, true), true, combo);
  }
});

test("comboOf: 修飾キーだけ・変換中・英数 / かなのような書けないキーは null。Mac 以外は Ctrl を mod に", () => {
  assert.equal(comboOf(key("Meta", "MetaLeft", { metaKey: true }), true), null);
  assert.equal(comboOf(key("Shift", "ShiftLeft", { shiftKey: true, metaKey: true }), true), null);
  assert.equal(comboOf({ ...key("Enter", "Enter"), keyCode: 229 }, true), null);
  assert.equal(comboOf({ ...key("Enter", "Enter"), isComposing: true }, true), null);
  assert.equal(comboOf(key("Lang2", "Lang2"), true), null);
  assert.equal(comboOf(key("Unidentified", ""), true), null);
  assert.equal(comboOf(key("k", "KeyK", { ctrlKey: true }), false), "mod+k");
});

test("normalizeCombo・sameCombo: 書いた順と大文字・小文字だけが違う書き方は同じキー", () => {
  assert.equal(normalizeCombo("mod+shift+u"), "shift+mod+u");
  assert.equal(normalizeCombo("shift+mod+Enter"), "shift+mod+Enter");
  assert.equal(normalizeCombo("mod+alt+code:KeyT"), "alt+mod+code:KeyT");
  assert.equal(normalizeCombo("mod++"), "mod++");
  assert.equal(sameCombo("mod+shift+U", "shift+mod+u"), true);
  assert.equal(sameCombo("mod+=", "mod++"), false);
  assert.equal(sameCombo("mod+k", "ctrl+k"), false);
});

test("modifiersLabel: 押している修飾キーだけを ⌃⌥⇧⌘ の順に", () => {
  assert.equal(modifiersLabel({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: true }, true), "⇧⌘");
  assert.equal(modifiersLabel({ metaKey: true, ctrlKey: true, altKey: true, shiftKey: false }, true), "⌃⌥⌘");
  assert.equal(modifiersLabel({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }, true), "");
  assert.equal(modifiersLabel({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: true }, false), "Ctrl+Shift");
});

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
