import assert from "node:assert/strict";
import { test } from "vitest";
import { closesPanel, type CloseKeyContext } from "./panelCloseKey";

const esc = { key: "Escape", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, defaultPrevented: false };
const base: CloseKeyContext = { closable: true, own: true, dialogOpen: false };

test("閉じるキーで閉じる欄は、中で押した Esc で閉じる（ほかのキー・閉じない欄では閉じない）", () => {
  assert.equal(closesPanel(esc, base), true);
  assert.equal(closesPanel({ ...esc, key: "Enter" }, base), false);
  assert.equal(closesPanel(esc, { ...base, closable: false }), false);
});

test("日本語入力の変換をやめる Esc・中の部品が使った Esc・ダイアログが開いているときは閉じない", () => {
  assert.equal(closesPanel({ ...esc, isComposing: true }, base), false);
  assert.equal(closesPanel({ ...esc, keyCode: 229 }, base), false);
  assert.equal(closesPanel({ ...esc, defaultPrevented: true }, base), false);
  assert.equal(closesPanel(esc, { ...base, dialogOpen: true }), false);
});

test("中の入れ子の欄（チャットの中の右の欄）で押した Esc では、外の欄は閉じない", () => {
  assert.equal(closesPanel(esc, { ...base, own: false }), false);
});
