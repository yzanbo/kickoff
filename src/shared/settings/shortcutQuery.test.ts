import assert from "node:assert/strict";
import { test } from "vitest";
import { parseKeyText, shortcutQueryMatcher } from "./shortcutQuery";

test("parseKeyText: 記号・英語の名前・+ でのつなぎを、修飾キーの組とキーに読む", () => {
  const read = (text: string) => {
    const parsed = parseKeyText(text);
    return parsed && [[...parsed.mods].sort().join("+"), parsed.key];
  };
  assert.deepEqual(read("⇧⌘U"), ["mod+shift", "u"]);
  assert.deepEqual(read("cmd shift u"), ["mod+shift", "u"]);
  assert.deepEqual(read("cmd+shift+u"), ["mod+shift", "u"]);
  assert.deepEqual(read("⌘+"), ["mod", "+"]);
  assert.deepEqual(read("cmd++"), ["mod", "+"]);
  assert.deepEqual(read("return"), ["", "enter"]);
  assert.deepEqual(read("⌘"), ["mod", ""]);
  assert.equal(read("新しい チャット"), null);
});

test("shortcutQueryMatcher: 空の文はどれにも合い、名前は大文字・小文字によらず一部で合う", () => {
  assert.equal(shortcutQueryMatcher("  ")(["何でも"], []), true);
  const match = shortcutQueryMatcher("git");
  assert.equal(match(["Git の変更", "どこでも"], []), true);
  assert.equal(match(["新しいチャット"], ["⌘N"]), false);
});

test("shortcutQueryMatcher: キーは修飾キーの組とキーで比べる（修飾キーだけなら、それを含むキー）", () => {
  const keys = (query: string, labels: string[]) => shortcutQueryMatcher(query)([], labels);
  assert.equal(keys("cmd shift u", ["⇧⌘U"]), true);
  assert.equal(keys("⌘⇧U", ["⇧⌘U"]), true);
  // キーまで書いたら修飾キーの組はちょうど同じ（⇧⌘Enter で ⌘Enter は合わない）
  assert.equal(keys("⇧⌘Enter", ["⌘Enter"]), false);
  assert.equal(keys("⌘Enter", ["⇧⌘Enter"]), false);
  assert.equal(keys("return", ["Enter"]), true);
  // 修飾キーだけの文は、それを含むキーに合う
  assert.equal(keys("⌥", ["⌥⌘↑"]), true);
  assert.equal(keys("⌥", ["⌘↑"]), false);
  // 1〜9 をまとめた項目は 1 つずつのキーで比べる
  assert.equal(keys("⌃3", ["⌃1", "⌃2", "⌃3"]), true);
});
