import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { comboOf, isKeyCombo, keyLabel, matchKey, modifiersLabel, normalizeCombo, sameCombo } from "./keyCombo";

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
    // ⌥ つきの記号の表示は US 配列で出る文字（JIS にだけあるキーは刻んである文字。JIS の ⌥¥ は "\"）
    [key("æ", "Quote", { altKey: true }), "alt+code:Quote", "⌥'"],
    [key("…", "Semicolon", { altKey: true, metaKey: true }), "alt+mod+code:Semicolon", "⌥⌘;"],
    [key("\\", "IntlYen", { altKey: true }), "alt+code:IntlYen", "⌥¥"],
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

test("keyLabel: 記号のキーの位置は、どれも位置の名前のままでなく文字で出す", () => {
  for (const code of ["Backquote", "Backslash", "BracketLeft", "BracketRight", "Comma", "Equal", "Minus", "Period", "Quote", "Semicolon", "Slash", "IntlYen", "IntlRo"]) {
    const label = keyLabel(`alt+code:${code}`, true);
    assert.equal(label.length, 2, `${code}: ${label}`);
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

test("isKeyCombo: 知っている修飾キーを重ねずに書き、キーは名前・F キー・1 文字・キーの位置のものだけ読める", () => {
  for (const combo of ["mod+k", "shift+mod+Enter", "ctrl+code:Digit1", "alt+mod+code:KeyH", "F2", "mod++", "mod+ ", "Escape", "?"]) assert.equal(isKeyCombo(combo), true, combo);
  for (const combo of ["", "mod+", "cmd+k", "mod+mod+k", "mod+shift+shift+y", "mod+Enterr", "code:digit1", "mod+ab"]) assert.equal(isKeyCombo(combo), false, combo);
});
