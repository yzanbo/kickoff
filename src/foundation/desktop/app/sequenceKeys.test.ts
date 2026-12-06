import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyPress } from "./firstKeys";
import { tapKeyOfInput, waitedKeyOf } from "./sequenceKeys";

const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({ key, code, meta: false, control: false, alt: false, shift: false, ...mods });

test("waitedKeyOf: 修飾キーだけのキーのほかすべてを、画面の形にして渡す（合わないキー・Esc も画面が受ける）", () => {
  assert.deepEqual(waitedKeyOf(press("s", "KeyS", { meta: true })), { key: "s", code: "KeyS", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false });
  assert.equal(waitedKeyOf(press("Escape", "Escape"))?.key, "Escape");
  assert.equal(waitedKeyOf(press("Meta", "MetaLeft", { meta: true })), null);
  assert.equal(waitedKeyOf(press("Shift", "ShiftRight", { shift: true })), null);
});

test("tapKeyOfInput: 押す・離すだけを、変換中・押し続けの印と一緒に渡す", () => {
  assert.deepEqual(tapKeyOfInput({ type: "keyUp", key: "Shift", isComposing: false, isAutoRepeat: false }, 120), {
    type: "up",
    key: "Shift",
    time: 120,
    composing: false,
    repeat: false,
  });
  assert.equal(tapKeyOfInput({ type: "char", key: "a", isComposing: false, isAutoRepeat: false }, 0), null);
});
