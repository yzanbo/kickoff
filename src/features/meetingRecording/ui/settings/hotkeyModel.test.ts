import assert from "node:assert/strict";
import { test } from "vitest";
import { hotkeyLabel } from "@shared/meetingRecording/hotkey";
import { hotkeyOfPress, type PressedKey } from "./hotkeyModel";

const press = (code: string, mods: Partial<PressedKey> = {}): PressedKey => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("hotkeyOfPress: ⌃⌥⌘ と英字を accelerator にする（表示は hotkeyLabel と合う）", () => {
  const got = hotkeyOfPress(press("KeyR", { ctrlKey: true, altKey: true, metaKey: true }));
  assert.deepEqual(got, { ok: true, accelerator: "Control+Option+Command+R" });
  assert.equal(hotkeyLabel(got.ok ? got.accelerator : ""), "⌃⌥⌘R");
});

test("hotkeyOfPress: ⇧ は数に入れずに添え、数字・F キーも受ける", () => {
  assert.deepEqual(hotkeyOfPress(press("Digit5", { altKey: true, metaKey: true, shiftKey: true })), { ok: true, accelerator: "Option+Shift+Command+5" });
  assert.deepEqual(hotkeyOfPress(press("F12", { ctrlKey: true, metaKey: true })), { ok: true, accelerator: "Control+Command+F12" });
});

test("hotkeyOfPress: 修飾キーだけなら続きを待ち、強い修飾キーが 1 つ・記号のキーは断る", () => {
  assert.equal(hotkeyOfPress(press("MetaLeft", { metaKey: true })), null);
  assert.equal(hotkeyOfPress(press("ShiftRight", { shiftKey: true })), null);
  assert.equal(hotkeyOfPress(press("KeyR", { metaKey: true, shiftKey: true }))?.ok, false);
  assert.equal(hotkeyOfPress(press("Slash", { ctrlKey: true, metaKey: true }))?.ok, false);
});
