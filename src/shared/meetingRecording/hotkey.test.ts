import assert from "node:assert/strict";
import { test } from "vitest";
import { hotkeyLabel, MEETING_RECORDING_DEFAULT_HOTKEYS, meetingRecordingHotkeyOf } from "./hotkey";

test("ほかのアプリの上でも効くキー: 設定がなければ既定で、開発版は製品版と別のキー", () => {
  assert.notEqual(MEETING_RECORDING_DEFAULT_HOTKEYS.production, MEETING_RECORDING_DEFAULT_HOTKEYS.development);
  assert.equal(meetingRecordingHotkeyOf(null, false), "Control+Option+Command+R");
  assert.equal(meetingRecordingHotkeyOf(null, true), "Control+Option+Command+D");
  assert.equal(meetingRecordingHotkeyOf("Command+Shift+9", true), "Command+Shift+9");
});

test("キーの表示: 修飾キーは Mac の並び（⌃⌥⇧⌘）の印にし、1 文字のキーは大文字にする", () => {
  assert.equal(hotkeyLabel("Control+Option+Command+R"), "⌃⌥⌘R");
  assert.equal(hotkeyLabel("Command+Shift+9"), "⇧⌘9");
  assert.equal(hotkeyLabel("CmdOrCtrl+Alt+F5"), "⌥⌘F5");
});
