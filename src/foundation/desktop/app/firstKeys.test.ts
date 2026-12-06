import assert from "node:assert/strict";
import { test } from "vitest";
import type { AppMenuItemSpec } from "@shared/foundation/ipc";
import { firstKeyOf, matchesAccelerator, type KeyPress } from "./firstKeys";

/** 押したキー（書いた修飾キーだけ押している） */
const press = (key: string, code: string, mods: Partial<KeyPress> = {}): KeyPress => ({ key, code, meta: false, control: false, alt: false, shift: false, ...mods });

test("matchesAccelerator: 修飾キーはちょうど同じ。英字は出る文字（大文字・小文字を問わない）、⌥ つきはキーの位置で比べる", () => {
  assert.equal(matchesAccelerator(press("w", "KeyW", { meta: true }), "Command+W"), true);
  assert.equal(matchesAccelerator(press("W", "KeyW", { meta: true, shift: true }), "Shift+Command+W"), true);
  assert.equal(matchesAccelerator(press("w", "KeyW", { meta: true, shift: true }), "Command+W"), false);
  assert.equal(matchesAccelerator(press("w", "KeyW", { meta: true, control: true }), "Command+W"), false);
  assert.equal(matchesAccelerator(press("w", "KeyW", { control: true }), "Command+W"), false);
  // ⌥ で出る文字が変わる（⌥⌘W は ∑）
  assert.equal(matchesAccelerator(press("∑", "KeyW", { meta: true, alt: true }), "Alt+Command+W"), true);
  // ⌥ なしは出る文字で比べる（配列でキーの位置が違っても、W が出るキーで合う）
  assert.equal(matchesAccelerator(press("w", "Comma", { meta: true }), "Command+W"), true);
  assert.equal(matchesAccelerator(press(",", "KeyW", { meta: true }), "Command+W"), false);
});

test("matchesAccelerator: 数字は ⇧・⌥ つきならキーの位置、記号は Shift を書いていなければ Shift を問わない、名前で書くキー", () => {
  assert.equal(matchesAccelerator(press("3", "Digit3", { control: true }), "Control+3"), true);
  assert.equal(matchesAccelerator(press("#", "Digit3", { meta: true, shift: true }), "Shift+Command+3"), true);
  assert.equal(matchesAccelerator(press("[", "BracketLeft", { meta: true }), "Command+["), true);
  assert.equal(matchesAccelerator(press("+", "Equal", { meta: true, shift: true }), "Command+Plus"), true);
  assert.equal(matchesAccelerator(press("+", "Semicolon", { meta: true }), "Command+Plus"), true);
  assert.equal(matchesAccelerator(press("Tab", "Tab", { control: true, shift: true }), "Control+Tab"), false);
  assert.equal(matchesAccelerator(press("Tab", "Tab", { control: true }), "Control+Tab"), true);
  assert.equal(matchesAccelerator(press("Enter", "Enter", { meta: true }), "Command+Return"), true);
  assert.equal(matchesAccelerator(press("ArrowUp", "ArrowUp", { control: true }), "Control+Up"), true);
  assert.equal(matchesAccelerator(press(" ", "Space", { meta: true }), "Command+Space"), true);
  assert.equal(matchesAccelerator(press("F5", "F5"), "F5"), true);
});

const ITEMS: AppMenuItemSpec[] = [
  { id: "panel.closeTab", place: "file", label: "タブを閉じる", accelerators: ["Command+W", "Control+W"], first: true },
  { id: "view.refresh", place: "view", label: "いま見ているものを取り直す", accelerators: ["Command+R"] },
];

test("firstKeyOf: 先に受ける項目のいまのキー・ウィンドウを閉じる・終了だけ。ほかのキーと押し方が違うキーは null", () => {
  assert.deepEqual(firstKeyOf(press("w", "KeyW", { meta: true }), ITEMS), { item: "panel.closeTab" });
  assert.deepEqual(firstKeyOf(press("w", "KeyW", { control: true }), ITEMS), { item: "panel.closeTab" });
  assert.equal(firstKeyOf(press("W", "KeyW", { meta: true, shift: true }), ITEMS), "closeWindow");
  assert.equal(firstKeyOf(press("q", "KeyQ", { meta: true }), ITEMS), "quit");
  // 先に受けない項目（⌘R はページが使えばページの読み込み直し）
  assert.equal(firstKeyOf(press("r", "KeyR", { meta: true }), ITEMS), null);
  assert.equal(firstKeyOf(press("q", "KeyQ", { meta: true, shift: true }), ITEMS), null);
  // タブを閉じるキーを変えたら、元のキーは先に受けない
  const changed = [{ ...ITEMS[0], accelerators: ["Alt+Command+W"] }];
  assert.equal(firstKeyOf(press("w", "KeyW", { meta: true }), changed), null);
  assert.deepEqual(firstKeyOf(press("∑", "KeyW", { meta: true, alt: true }), changed), { item: "panel.closeTab" });
});
