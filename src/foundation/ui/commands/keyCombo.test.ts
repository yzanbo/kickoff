import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { comboOf, isKeyCombo, keyLabel, matchKey, modifiersLabel, normalizeCombo, parseCombo, sameCombo } from "./keyCombo";

test("comboOf: 押したキーを書き方にし、Mac の表示はメニューと同じ ⌃⌥⇧⌘ の順", () => {
  const rows: [KeyInput, string, string][] = [
    [keyInput("k", { code: "KeyK", metaKey: true }), "mod+k", "⌘K"],
    // ⇧ つきの英字は ⇧ を書き、小文字にそろえる
    [keyInput("U", { code: "KeyU", metaKey: true, shiftKey: true }), "shift+mod+u", "⇧⌘U"],
    // ⌥ つきは文字が変わるので、キーの位置で書く（⌥⌘T は "†"、⌥E は文字を待つ "Dead"）
    [keyInput("†", { code: "KeyT", metaKey: true, altKey: true }), "alt+mod+code:KeyT", "⌥⌘T"],
    [keyInput("Dead", { code: "KeyE", altKey: true, ctrlKey: true }), "ctrl+alt+code:KeyE", "⌃⌥E"],
    [keyInput("/", { code: "Slash", metaKey: true }), "mod+/", "⌘/"],
    // ⇧ つきの記号は出た文字で書き、⇧ を書かない（判定が記号の ⇧ を問わない。US の ⌘⇧= は "+"）
    [keyInput("?", { code: "Slash", metaKey: true, shiftKey: true }), "mod+?", "⌘?"],
    [keyInput("+", { code: "Equal", metaKey: true, shiftKey: true }), "mod++", "⌘+"],
    [keyInput("~", { code: "Backquote", ctrlKey: true, shiftKey: true }), "ctrl+~", "⌃~"],
    [keyInput("÷", { code: "Slash", metaKey: true, altKey: true }), "alt+mod+code:Slash", "⌥⌘/"],
    // ⌥ つきの記号の表示は US 配列で出る文字（JIS にだけあるキーは刻んである文字。JIS の ⌥¥ は "\"）
    [keyInput("æ", { code: "Quote", altKey: true }), "alt+code:Quote", "⌥'"],
    [keyInput("…", { code: "Semicolon", altKey: true, metaKey: true }), "alt+mod+code:Semicolon", "⌥⌘;"],
    [keyInput("\\", { code: "IntlYen", altKey: true }), "alt+code:IntlYen", "⌥¥"],
    // 数字: ⇧・⌥ つきは位置で書く
    [keyInput("1", { code: "Digit1", ctrlKey: true }), "ctrl+1", "⌃1"],
    [keyInput("!", { code: "Digit1", metaKey: true, shiftKey: true }), "shift+mod+code:Digit1", "⇧⌘1"],
    [keyInput("Enter", { code: "Enter" }), "Enter", "Enter"],
    [keyInput("Enter", { code: "Enter", metaKey: true, shiftKey: true }), "shift+mod+Enter", "⇧⌘Enter"],
    [keyInput("Tab", { code: "Tab", shiftKey: true }), "shift+Tab", "⇧Tab"],
    [keyInput("ArrowUp", { code: "ArrowUp", metaKey: true, altKey: true }), "alt+mod+ArrowUp", "⌥⌘↑"],
    [keyInput(" ", { code: "Space" }), " ", "Space"],
    [keyInput(" ", { code: "Space", metaKey: true, shiftKey: true }), "shift+mod+ ", "⇧⌘Space"],
    // ⌥Space はノーブレークスペースが出る
    [keyInput(" ", { code: "Space", altKey: true, metaKey: true }), "alt+mod+code:Space", "⌥⌘Space"],
    [keyInput("F5", { code: "F5", metaKey: true }), "mod+F5", "⌘F5"],
    [keyInput("j", { code: "KeyJ" }), "j", "J"],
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
  assert.equal(comboOf(keyInput("Meta", { code: "MetaLeft", metaKey: true }), true), null);
  assert.equal(comboOf(keyInput("Shift", { code: "ShiftLeft", shiftKey: true, metaKey: true }), true), null);
  assert.equal(comboOf(keyInput("Enter", { code: "Enter", keyCode: 229 }), true), null);
  assert.equal(comboOf(keyInput("Enter", { code: "Enter", isComposing: true }), true), null);
  assert.equal(comboOf(keyInput("Lang2", { code: "Lang2" }), true), null);
  assert.equal(comboOf(keyInput("Unidentified"), true), null);
  assert.equal(comboOf(keyInput("k", { code: "KeyK", ctrlKey: true }), false), "mod+k");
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

test("parseCombo: 書いた順の修飾キー（知らない名前は省く）とキーに分け、同じ書き方には覚えた同じ値を返す", () => {
  assert.deepEqual(parseCombo("mod+shift+K"), { mods: ["mod", "shift"], key: "K", byCode: false });
  assert.deepEqual(parseCombo("alt+mod+code:KeyT"), { mods: ["alt", "mod"], key: "KeyT", byCode: true });
  assert.deepEqual(parseCombo("cmd+mod++"), { mods: ["mod"], key: "+", byCode: false });
  assert.equal(parseCombo("mod+k"), parseCombo("mod+k"));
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
