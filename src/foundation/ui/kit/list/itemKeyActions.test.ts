import assert from "node:assert/strict";
import { test } from "vitest";
import { localKey } from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { clearPicksOnKey, opensItem } from "./itemKeyActions";

// ⌘ は Mac で metaKey、ほかで Ctrl（テストを流す OS によらず同じ判定を見る）
const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true };

/** 既定を止めたかを覚えるキーの知らせ */
const press = (key: string) => {
  const e = { ...keyInput(key), preventDefault() { e.defaultPrevented = true; } };
  return e;
};

/** 選んだものの偽物（外したかを覚える） */
const picksOf = (selected: string[]) => {
  const picks = { selected, cleared: false, clear() { picks.cleared = true; } };
  return picks;
};

const clearSelection = localKey({ id: "x.clearSelection", title: "選ぶのをやめる", keys: "Escape", where: "一覧" });

test("opensItem: 開くキー（Space）と名前を変えるキー（Enter）で開き、修飾キーを添えたキー・変換中のキー・ほかのキーでは開かない", () => {
  assert.equal(opensItem(keyInput(" ")), true);
  assert.equal(opensItem(keyInput("Enter")), true);
  assert.equal(opensItem(keyInput("Enter", mod)), false);
  assert.equal(opensItem(keyInput("Enter", { isComposing: true })), false);
  assert.equal(opensItem(keyInput("Enter", { keyCode: 229 })), false);
  assert.equal(opensItem(keyInput("x")), false);
});

test("clearPicksOnKey: 選んでいるときだけ、選ぶのをやめるキーで外して既定の動きを止める", () => {
  const picked = picksOf(["a"]);
  const esc = press("Escape");
  clearPicksOnKey(esc, clearSelection, picked);
  assert.equal(picked.cleared, true);
  assert.equal(esc.defaultPrevented, true);
  // ほかのキーは見ない
  const other = picksOf(["a"]);
  const enter = press("Enter");
  clearPicksOnKey(enter, clearSelection, other);
  assert.equal(other.cleared, false);
  assert.equal(enter.defaultPrevented, false);
});

test("clearPicksOnKey: 選んでいなければ止めない（パネルを閉じるキーなど、ほかの受け手に渡す）", () => {
  const none = picksOf([]);
  const esc = press("Escape");
  clearPicksOnKey(esc, clearSelection, none);
  assert.equal(none.cleared, false);
  assert.equal(esc.defaultPrevented, false);
});
