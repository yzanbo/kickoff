import assert from "node:assert/strict";
import { test } from "vitest";
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { composerKeys } from "./keys";
import { fieldKeyAction, heldSubmitHow, nextHeld, type FieldKeys, type SubmitHow } from "./messageFieldModel";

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
  assert.deepEqual(fieldKeyAction(keyInput("Enter"), chat, base), submitted("plain"));
  assert.deepEqual(fieldKeyAction(keyInput("Enter", mod), chat, base), submitted("now"));
  assert.deepEqual(fieldKeyAction(keyInput("Enter", { ...mod, shiftKey: true }), chat, base), submitted("later"));
  assert.equal(fieldKeyAction(keyInput("Enter", { shiftKey: true }), chat, base), null);
  assert.equal(fieldKeyAction(keyInput("Enter", { keyCode: 229 }), chat, base), null);
});

test("fieldKeyAction: 送るキーを押したままの繰り返しは、録音中でも候補の一覧でも使わずに捨てる（⇧Enter の改行は続く）", () => {
  const taken = { ...base, caller: () => true };
  for (const f of [base, taken, { ...taken, recording: true }]) {
    assert.deepEqual(fieldKeyAction(keyInput("Enter", { repeat: true }), chat, f), { kind: "held" });
    assert.deepEqual(fieldKeyAction(keyInput("Enter", { ...mod, repeat: true }), chat, f), { kind: "held" });
  }
  assert.deepEqual(fieldKeyAction(keyInput("Enter", { repeat: true }), edit, base), { kind: "held" });
  assert.equal(fieldKeyAction(keyInput("Enter", { shiftKey: true, repeat: true }), chat, base), null);
});

test("nextHeld: 押している修飾キーを読み直し、どれも押していなければ null。同じ組なら前の値のまま", () => {
  const meta = nextHeld(null, keyInput("Meta", { metaKey: true }));
  assert.deepEqual(meta, { metaKey: true, ctrlKey: false, altKey: false, shiftKey: false });
  assert.equal(nextHeld(meta, keyInput("Enter", { metaKey: true })), meta);
  assert.deepEqual(nextHeld(meta, keyInput("Shift", { metaKey: true, shiftKey: true })), { metaKey: true, ctrlKey: false, altKey: false, shiftKey: true });
  assert.equal(nextHeld(meta, keyInput("Meta")), null);
});

test("heldSubmitHow: 「あとで」「いま」のキーの修飾キーをちょうど押している間、その送り方を光らせる（変えたキーなら、その修飾キー）", () => {
  const held = (mods: Partial<KeyInput>) => ({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(heldSubmitHow(held(mod), chat, {}), "now");
  assert.equal(heldSubmitHow(held({ ...mod, shiftKey: true }), chat, {}), "later");
  assert.equal(heldSubmitHow(held({ shiftKey: true }), chat, {}), undefined);
  assert.equal(heldSubmitHow(null, chat, {}), undefined);
  // 書き直しの欄（いま・あとでのキーがない）は光らせない
  assert.equal(heldSubmitHow(held(mod), edit, {}), undefined);
  // 「いま」のキーを ⌥Enter に変えたら、⌥ で光り ⌘ では光らない
  const changed = { [composerKeys.sendNow.id]: ["alt+Enter"] };
  assert.equal(heldSubmitHow(held({ altKey: true }), chat, changed), "now");
  assert.equal(heldSubmitHow(held(mod), chat, changed), undefined);
});

test("fieldKeyAction: 書き直しの欄は Enter と ⌘Enter で保存し、いまのキーがあればそちらが先（送信待ちの書き直しの ⌘Enter）", () => {
  assert.deepEqual(fieldKeyAction(keyInput("Enter"), edit, base), submitted("plain"));
  assert.deepEqual(fieldKeyAction(keyInput("Enter", mod), edit, base), submitted("plain"));
  // いま・あとでのキーのない欄では、⌘⇧Enter は送らない
  assert.equal(fieldKeyAction(keyInput("Enter", { ...mod, shiftKey: true }), edit, base), null);
  assert.deepEqual(fieldKeyAction(keyInput("Enter", mod), { ...edit, now: composerKeys.sendNow }, base), submitted("now"));
});

test("fieldKeyAction: 録音中の送るキーは、呼ぶ側（候補の一覧）より先に、文字にしてから送る", () => {
  let asked = false;
  const caller = () => (asked = true);
  assert.deepEqual(fieldKeyAction(keyInput("Enter"), chat, { ...base, recording: true, caller }), submitted("plain"));
  assert.deepEqual(fieldKeyAction(keyInput("Enter", mod), chat, { ...base, recording: true, caller }), submitted("now"));
  assert.equal(asked, false);
  // 録音中でも ⇧Enter は改行（呼ぶ側に渡す）
  assert.deepEqual(fieldKeyAction(keyInput("Enter", { shiftKey: true }), chat, { ...base, recording: true, caller }), { kind: "handled" });
});

test("fieldKeyAction: 呼ぶ側 → 音声 → 送る → やめるの順に見る", () => {
  const order: string[] = [];
  const caller = () => (order.push("caller"), false);
  const voice = () => (order.push("voice"), true);
  assert.deepEqual(fieldKeyAction(keyInput("Escape"), edit, { ...base, cancellable: true, caller, voice }), { kind: "handled" });
  assert.deepEqual(order, ["caller", "voice"]);
  assert.deepEqual(fieldKeyAction(keyInput("Escape"), edit, { ...base, cancellable: true }), { kind: "cancel" });
  // やめる関数・やめるキーがなければ扱わない（パネルを閉じるキーに任せる）
  assert.equal(fieldKeyAction(keyInput("Escape"), edit, base), null);
  assert.equal(fieldKeyAction(keyInput("Escape"), chat, { ...base, cancellable: true }), null);
  // 変換をやめる Esc はやめない
  assert.equal(fieldKeyAction(keyInput("Escape", { isComposing: true }), edit, { ...base, cancellable: true }), null);
});
