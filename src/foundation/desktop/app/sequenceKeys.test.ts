import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyPress } from "./firstKeys";
import { nestedSequenceKey, tapKeyOfInput } from "./sequenceKeys";

const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({ key, code, meta: false, control: false, alt: false, shift: false, ...mods });
const sequences = { firstSteps: ["Command+K"], taps: [] };

test("nestedSequenceKey: 待っていなければ 1 つ目に合うキーだけを、画面の形にして渡す", () => {
  assert.deepEqual(nestedSequenceKey(press("k", "KeyK", { meta: true }), sequences, false), {
    key: "k",
    code: "KeyK",
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  });
  assert.equal(nestedSequenceKey(press("s", "KeyS", { meta: true }), sequences, false), null);
  assert.equal(nestedSequenceKey(press("k", "KeyK"), sequences, false), null);
});

test("nestedSequenceKey: 待っている間は、修飾キーだけのキーのほかすべて（合わないキー・Esc も画面が受ける）", () => {
  assert.equal(nestedSequenceKey(press("s", "KeyS"), sequences, true)?.key, "s");
  assert.equal(nestedSequenceKey(press("Escape", "Escape"), sequences, true)?.key, "Escape");
  assert.equal(nestedSequenceKey(press("Meta", "MetaLeft", { meta: true }), sequences, true), null);
  assert.equal(nestedSequenceKey(press("Shift", "ShiftRight", { shift: true }), sequences, true), null);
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
