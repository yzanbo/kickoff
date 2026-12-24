import assert from "node:assert/strict";
import { test } from "vitest";
import { closesPanel, type CloseKeyContext } from "./panelCloseKey";

const esc = { key: "Escape", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, defaultPrevented: false };
const base: CloseKeyContext = { open: true, rules: { closeOnEsc: true }, fixed: false, own: true, dialogOpen: false };

test("開いている欄は、中で押した Esc で閉じる（ほかのキー・閉じている欄では何もしない）", () => {
  assert.equal(closesPanel(esc, base), true);
  assert.equal(closesPanel({ ...esc, key: "Enter" }, base), false);
  assert.equal(closesPanel(esc, { ...base, open: false }), false);
});

test("閉じるキーで閉じると決めた欄だけが閉じる（決めていない・登録のない・いつも開いておく欄と、画面そのものの欄は閉じない）", () => {
  assert.equal(closesPanel(esc, { ...base, rules: { closeOnEsc: false } }), false);
  assert.equal(closesPanel(esc, { ...base, rules: undefined }), false);
  assert.equal(closesPanel(esc, { ...base, rules: { closeOnEsc: true, alwaysOpen: true } }), false);
  assert.equal(closesPanel(esc, { ...base, fixed: true }), false);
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
