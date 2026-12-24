// 部品が自分で判定する、その場所だけで効くキー（matchKeyOf・matchDigitOf）の決まり
import assert from "node:assert/strict";
import { test } from "vitest";
import { FakeElement, FakeInput, keyInput, stubTextFields, targetOf } from "@/foundation/ui/testing/keyInput";
import { insideOverlays } from "@/foundation/ui/testing/overlays";
import { digitKeys, localKey, matchDigitOf, matchKeyOf } from "./index";

test("matchKeyOf: 文字を打たない場所（typing: false）の文字のキーは、その場所の中の文字を打つ欄（名前の欄など）では合わない", () => {
  stubTextFields();
  const next = localKey({ id: "x.next", title: "次の行へ", keys: ["j", "ArrowDown", "alt+code:KeyN"], where: "木", typing: false });
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(new FakeElement()) }), next, true), true);
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(new FakeInput()) }), next, true), false);
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(Object.assign(new FakeElement(), { isContentEditable: true })) }), next, true), false);
  assert.equal(matchKeyOf(keyInput("˜", { code: "KeyN", altKey: true, target: targetOf(new FakeInput()) }), next, true), false);
  // 文字にならないキーは欄の中でも合う
  assert.equal(matchKeyOf(keyInput("ArrowDown", { target: targetOf(new FakeInput()) }), next, true), true);
  // 文字を打つ所のキーは、欄の中でも合う（その欄が受けるキー）
  const field = localKey({ id: "x.wrap", title: "折り返す", keys: "alt+code:KeyZ", where: "エディタ" });
  assert.equal(matchKeyOf(keyInput("Ω", { code: "KeyZ", altKey: true, target: targetOf(new FakeInput()) }), field, true), true);
});

test("matchDigitOf: 1〜9 をまとめて持つ項目は、数字のキーの位置で何番目か（⌥・⇧ で文字が変わっても。合わない・変換中は -1）", () => {
  const pick = localKey({ id: "x.pick", title: "n 番目を選ぶ", keys: digitKeys("mod+alt"), digits: true, where: "欄" });
  assert.equal(matchDigitOf(keyInput("¡", { code: "Digit1", metaKey: true, altKey: true }), pick, true), 0);
  assert.equal(matchDigitOf(keyInput("ª", { code: "Digit9", metaKey: true, altKey: true }), pick, true), 8);
  assert.equal(matchDigitOf(keyInput("1", { code: "Digit1", metaKey: true }), pick, true), -1);
  assert.equal(matchDigitOf(keyInput("¡", { code: "Digit1", metaKey: true, altKey: true, isComposing: true }), pick, true), -1);
});

test("matchKeyOf・matchDigitOf: 部品の中に描いたダイアログ・ポップオーバーの中で押したキーは合わない（⌘ の付いたキーは、ポップオーバーの中からなら合う）", () => {
  const [stop, save] = [localKey({ id: "x.stop", title: "止める", keys: "Escape", where: "欄" }), localKey({ id: "x.save", title: "保存", keys: "mod+s", where: "欄" })];
  const answer = localKey({ id: "x.answer", title: "答える", keys: digitKeys(""), digits: true, where: "欄" });
  const [field, image, popover] = [insideOverlays(), insideOverlays({ layer: "dialog" }), insideOverlays({ layer: "[popover]" })];
  /** 欄（currentTarget）が受けたキーを、欄の中・中に描いたダイアログ・中に描いたポップオーバーの順に合わせる */
  const matches = (match: (e: ReturnType<typeof keyInput>) => unknown, key: string, mods: Parameters<typeof keyInput>[1] = {}) =>
    [field, image, popover].map((target) => match(keyInput(key, { ...mods, target, currentTarget: field, nativeEvent: {} })));
  assert.deepEqual(matches((e) => matchKeyOf(e, stop, true), "Escape"), [true, false, false]);
  assert.deepEqual(matches((e) => matchDigitOf(e, answer, true), "3", { code: "Digit3" }), [2, -1, -1]);
  assert.deepEqual(matches((e) => matchKeyOf(e, save, true), "s", { metaKey: true }), [true, false, true]);
  // window で聞く受け手（React の知らせでない）は、どこで押したキーも受ける
  assert.equal(matchKeyOf(keyInput("Escape", { target: image, currentTarget: null }), stop, true), true);
});
