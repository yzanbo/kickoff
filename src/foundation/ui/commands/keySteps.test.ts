import assert from "node:assert/strict";
import { test } from "vitest";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { digitOf, holdsModifiersOf, isKeyCombo, keyLabel, matchKey, normalizeCombo, sameCombo, typesText } from "./keyCombo";
import { ariaKeyOf, ariaKeysOf, menuAcceleratorOf, samePress } from "./keyNotations";
import { keyChipsOf, keyLabelsOf, type Command } from "./commands";
import { doubleTap, doubleTapOf, firstStepOf, isSequence, keySequence, splitSteps } from "./keySteps";

test("splitSteps: 1 回目と 2 回目を空白で分ける。Space のキー（\"+\" の後ろ・単独）は区切りにしない", () => {
  assert.deepEqual(splitSteps("mod+k mod+s"), ["mod+k", "mod+s"]);
  assert.deepEqual(splitSteps("mod+k s"), ["mod+k", "s"]);
  assert.deepEqual(splitSteps("shift shift"), ["shift", "shift"]);
  assert.deepEqual(splitSteps("mod+ "), ["mod+ "]);
  assert.deepEqual(splitSteps(" "), [" "]);
  // 1 回目が ⌘Space・2 回目が Space
  assert.deepEqual(splitSteps("mod+  mod+s"), ["mod+ ", "mod+s"]);
  assert.deepEqual(splitSteps("mod+k  "), ["mod+k", " "]);
  assert.equal(isSequence("mod+k"), false);
  assert.equal(isSequence("mod+k mod+s"), true);
  assert.equal(firstStepOf("mod+k mod+s"), "mod+k");
  assert.equal(firstStepOf("mod+k"), "mod+k");
});

test("doubleTapOf: 同じ修飾キーを 2 回だけ。書き方を作る関数と往復する", () => {
  assert.equal(doubleTapOf("shift shift"), "shift");
  assert.equal(doubleTapOf("mod mod"), "mod");
  assert.equal(doubleTapOf("shift mod"), null);
  assert.equal(doubleTapOf("mod+k mod+k"), null);
  assert.equal(doubleTapOf("shift"), null);
  assert.equal(doubleTap("alt"), "alt alt");
  assert.equal(keySequence("mod+k", "s"), "mod+k s");
});

test("keyLabel: 修飾キー 2 回は記号を並べ、2 つ続けるキーは空白で区切る（Mac 以外は名前）", () => {
  assert.equal(keyLabel("shift shift", true), "⇧⇧");
  assert.equal(keyLabel("mod mod", true), "⌘⌘");
  assert.equal(keyLabel("mod+k mod+s", true), "⌘K ⌘S");
  assert.equal(keyLabel("mod+k s", true), "⌘K S");
  assert.equal(keyLabel("mod+k  ", true), "⌘K Space");
  assert.equal(keyLabel("shift shift", false), "Shift Shift");
  assert.equal(keyLabel("mod+k mod+s", false), "Ctrl+K Ctrl+S");
});

test("2 回押すキーは 1 回の知らせに合わず、文字の入力・修飾キーを押している間の光り・数字のキーにもならない", () => {
  assert.equal(matchKey(keyInput("s", { metaKey: true }), "mod+k mod+s", true), false);
  assert.equal(matchKey(keyInput("Shift", { shiftKey: true }), "shift shift", true), false);
  assert.equal(typesText("mod+k s"), false);
  assert.equal(holdsModifiersOf({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }, "mod+k mod+s", true), false);
  assert.equal(digitOf("mod+k code:Digit1"), -1);
});

test("normalizeCombo・sameCombo・samePress: 1 回目と 2 回目をそれぞれ比べ、ふつうのキーとは同じにしない", () => {
  assert.equal(normalizeCombo("mod+shift+k mod+S"), "shift+mod+k mod+s");
  assert.equal(sameCombo("mod+k mod+s", "mod+K mod+s"), true);
  assert.equal(sameCombo("mod+k mod+s", "mod+k mod+d"), false);
  assert.equal(samePress("mod+k ctrl+3", "mod+k ctrl+code:Digit3", true), true);
  assert.equal(samePress("mod+k mod+s", "mod+s", true), false);
  assert.equal(samePress("shift shift", "shift shift", true), true);
});

test("isKeyCombo: 同じ修飾キー 2 回か、読めるキー 2 つの 2 回押すキーを読む", () => {
  assert.equal(isKeyCombo("shift shift"), true);
  assert.equal(isKeyCombo("mod+k mod+s"), true);
  assert.equal(isKeyCombo("mod+k s"), true);
  assert.equal(isKeyCombo("shift mod"), false);
  assert.equal(isKeyCombo("mod+k shift"), false);
  assert.equal(isKeyCombo("mod+k hyper+s"), false);
});

test("メニュー・読み上げの書き方: 2 回押すキーは表せないので null", () => {
  assert.equal(menuAcceleratorOf("mod+k mod+s"), null);
  assert.equal(menuAcceleratorOf("shift shift"), null);
  assert.equal(ariaKeyOf("mod+k mod+s", true), null);
});

test("チップ・キーの表示の並び・読み上げ: 2 回押すキーも記号で 1 つのチップにし、読み上げには 1 回押しだけを渡す", () => {
  const save: Command = { id: "t.save", title: "保存", keys: ["mod+k mod+s", "shift shift", "mod+s"], run: () => {} };
  assert.deepEqual(
    keyChipsOf(save, ["mod+k mod+s", "shift shift"], true).map((chip) => chip.label),
    ["⌘K ⌘S", "⇧⇧"],
  );
  assert.deepEqual(keyLabelsOf(save, {}, true), ["⌘K ⌘S", "⇧⇧", "⌘S"]);
  assert.equal(ariaKeysOf(["mod+k mod+s", "shift shift", "mod+s"], true), "Meta+S");
});
