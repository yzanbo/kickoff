import assert from "node:assert/strict";
import { test } from "vitest";
import { keyLabelsOf } from "@/foundation/ui/commands";
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { findCountText } from "./FindField";
import { findOptionOfKey } from "./FindOptionButtons";
import { findKeys } from "./keys";

test("findCountText: 誤り・空・見つからない・何番目か・まだ移っていない・数えるのをやめた", () => {
  assert.equal(findCountText({ invalid: true, query: "(", total: 0, current: null }), "誤り");
  assert.equal(findCountText({ invalid: false, query: "", total: 3, current: 0 }), "");
  assert.equal(findCountText({ invalid: false, query: "a", total: 0, current: null }), "0 件");
  assert.equal(findCountText({ invalid: false, query: "a", total: 5, current: 1 }), "2/5");
  assert.equal(findCountText({ invalid: false, query: "a", total: 5, current: null }), "5 件");
  assert.equal(findCountText({ invalid: false, query: "a", total: 19999, current: 0, capped: true }), "1/19999+");
  assert.equal(findCountText({ invalid: false, query: "a", total: 19999, current: null, capped: true }), "19999+ 件");
});

test("findOptionOfKey: ⌥⌘C / ⌥⌘W / ⌥⌘R（キーの位置）を探し方の切り替えに読み、ほかの修飾キーが付いたキー・変換中のキーは読まない", () => {
  // ⌘ は Mac で metaKey、ほかで Ctrl（テストを流す OS によらず同じ判定を見る）。⌥ を押すと文字が変わるので key は見ない
  const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true };
  const key = (code: string, mods: Partial<KeyInput> = {}): KeyInput => keyInput("∂", { code, altKey: true, ...mod, ...mods });
  assert.equal(findOptionOfKey(key("KeyC")), "caseSensitive");
  assert.equal(findOptionOfKey(key("KeyW")), "wholeWord");
  assert.equal(findOptionOfKey(key("KeyR")), "regex");
  assert.equal(findOptionOfKey(key("KeyX")), null);
  assert.equal(findOptionOfKey(key("KeyC", { altKey: false })), null);
  assert.equal(findOptionOfKey(key("KeyC", { shiftKey: true })), null);
  assert.equal(findOptionOfKey(key("KeyC", { isComposing: true })), null);
});

test("探し方の切り替えのキーは、ボタンの説明に Mac の並び（⌥⌘）で出す", () => {
  assert.deepEqual(keyLabelsOf(findKeys.caseSensitive, {}, true), ["⌥⌘C"]);
  assert.deepEqual(keyLabelsOf(findKeys.wholeWord, {}, true), ["⌥⌘W"]);
  assert.deepEqual(keyLabelsOf(findKeys.regex, {}, true), ["⌥⌘R"]);
});
