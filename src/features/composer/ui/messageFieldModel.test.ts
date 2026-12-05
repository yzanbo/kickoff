import assert from "node:assert/strict";
import { test } from "vitest";
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { composerKeys } from "./keys";
import { fieldKeyAction, keyHints, type FieldKeys, type SubmitHow } from "./messageFieldModel";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
// ⌘ は Mac で metaKey、ほかで Ctrl（テストを流す OS によらず同じ判定を見る）
const mod = IS_MAC ? { metaKey: true } : { ctrlKey: true };
const no = () => false;
const base = { recording: false, cancellable: false, caller: no, voice: no };
/** チャット欄（送る・いま・あとで） */
const chat: FieldKeys = { submit: composerKeys.send, now: composerKeys.sendNow, later: composerKeys.sendLater };
/** 書き直しの欄（保存・やめる） */
const edit: FieldKeys = { submit: composerKeys.saveEdit, cancel: composerKeys.cancelEdit };
const submitted = (how: SubmitHow) => ({ kind: "submit", how });

test("fieldKeyAction: チャット欄は Enter で送る・⌘Enter はいま・⌘⇧Enter はあとで・⇧Enter は改行・変換を確定する Enter は送らない", () => {
  assert.deepEqual(fieldKeyAction(key("Enter"), chat, base), submitted("plain"));
  assert.deepEqual(fieldKeyAction(key("Enter", mod), chat, base), submitted("now"));
  assert.deepEqual(fieldKeyAction(key("Enter", { ...mod, shiftKey: true }), chat, base), submitted("later"));
  assert.equal(fieldKeyAction(key("Enter", { shiftKey: true }), chat, base), null);
  assert.equal(fieldKeyAction(key("Enter", { keyCode: 229 }), chat, base), null);
});

test("fieldKeyAction: 書き直しの欄は Enter と ⌘Enter で保存し、いまのキーがあればそちらが先（送信待ちの書き直しの ⌘Enter）", () => {
  assert.deepEqual(fieldKeyAction(key("Enter"), edit, base), submitted("plain"));
  assert.deepEqual(fieldKeyAction(key("Enter", mod), edit, base), submitted("plain"));
  // いま・あとでのキーのない欄では、⌘⇧Enter は送らない
  assert.equal(fieldKeyAction(key("Enter", { ...mod, shiftKey: true }), edit, base), null);
  assert.deepEqual(fieldKeyAction(key("Enter", mod), { ...edit, now: composerKeys.sendNow }, base), submitted("now"));
});

test("fieldKeyAction: 録音中の送るキーは、呼ぶ側（候補の一覧）より先に、文字にしてから送る", () => {
  let asked = false;
  const caller = () => (asked = true);
  assert.deepEqual(fieldKeyAction(key("Enter"), chat, { ...base, recording: true, caller }), submitted("plain"));
  assert.deepEqual(fieldKeyAction(key("Enter", mod), chat, { ...base, recording: true, caller }), submitted("now"));
  assert.equal(asked, false);
  // 録音中でも ⇧Enter は改行（呼ぶ側に渡す）
  assert.deepEqual(fieldKeyAction(key("Enter", { shiftKey: true }), chat, { ...base, recording: true, caller }), { kind: "handled" });
});

test("fieldKeyAction: 呼ぶ側 → 音声 → 送る → やめるの順に見る", () => {
  const order: string[] = [];
  const caller = () => (order.push("caller"), false);
  const voice = () => (order.push("voice"), true);
  assert.deepEqual(fieldKeyAction(key("Escape"), edit, { ...base, cancellable: true, caller, voice }), { kind: "handled" });
  assert.deepEqual(order, ["caller", "voice"]);
  assert.deepEqual(fieldKeyAction(key("Escape"), edit, { ...base, cancellable: true }), { kind: "cancel" });
  // やめる関数・やめるキーがなければ扱わない（パネルを閉じるキーに任せる）
  assert.equal(fieldKeyAction(key("Escape"), edit, base), null);
  assert.equal(fieldKeyAction(key("Escape"), chat, { ...base, cancellable: true }), null);
  // 変換をやめる Esc はやめない
  assert.equal(fieldKeyAction(key("Escape", { isComposing: true }), edit, { ...base, cancellable: true }), null);
});

test("keyHints: 「キー で〜」をつなぎ、キーのないものは省く（どれもなければ空）", () => {
  assert.equal(keyHints([["Enter", "保存"], ["Esc", "やめる"]]), "Enter で保存・Esc でやめる");
  assert.equal(keyHints([["Enter", "送信"], ["⇧Enter", "改行"]], "、"), "Enter で送信、⇧Enter で改行");
  assert.equal(keyHints([[null, "保存"], ["Esc", "やめる"]]), "Esc でやめる");
  assert.equal(keyHints([[null, "保存"]]), "");
});
