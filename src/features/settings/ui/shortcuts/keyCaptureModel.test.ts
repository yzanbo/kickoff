import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, keyChipsOf, localKey } from "@/foundation/ui/commands";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { captureStep, reassignChanges, reassignNotices, withChip, withoutChip } from "./keyCaptureModel";

const send = localKey({ id: "x.send", title: "送る", keys: "mod+shift+Enter", where: "欄" });
const projectN = localKey({ id: "x.n", title: "n 番目", keys: digitKeys("ctrl"), digits: true, where: "欄" });

test("captureStep: 修飾キー付きのキー・文字・矢印はそのまま覚え、Enter・Esc・Tab・⇧Tab だけはふつうの欄と同じ動き", () => {
  assert.deepEqual(captureStep(keyInput("b", { code: "KeyB", metaKey: true }), send, true), { kind: "set", keys: ["mod+b"] });
  assert.deepEqual(captureStep(keyInput("Enter", { code: "Enter", metaKey: true }), send, true), { kind: "set", keys: ["mod+Enter"] });
  assert.deepEqual(captureStep(keyInput("j", { code: "KeyJ" }), send, true), { kind: "set", keys: ["j"] });
  assert.deepEqual(captureStep(keyInput("Escape", { code: "Escape", altKey: true }), send, true), { kind: "set", keys: ["alt+Escape"] });
  assert.deepEqual(captureStep(keyInput("Enter", { code: "Enter" }), send, true), { kind: "close" });
  assert.deepEqual(captureStep(keyInput("Escape", { code: "Escape" }), send, true), { kind: "close" });
  assert.deepEqual(captureStep(keyInput("Tab", { code: "Tab" }), send, true), { kind: "pass" });
  assert.deepEqual(captureStep(keyInput("Tab", { code: "Tab", shiftKey: true }), send, true), { kind: "pass" });
});

test("captureStep: 修飾キーだけ・変換中は待ち、覚えられないキーは断る。既定と同じキーは既定の書き方のまま", () => {
  assert.deepEqual(captureStep(keyInput("Meta", { code: "MetaLeft", metaKey: true, shiftKey: true }), send, true), { kind: "hold", held: "⇧⌘" });
  assert.deepEqual(captureStep(keyInput("Enter", { code: "Enter", keyCode: 229 }), send, true), { kind: "hold", held: "" });
  assert.deepEqual(captureStep(keyInput("Lang1", { code: "Lang1" }), send, true), { kind: "unknown" });
  // 既定は "mod+shift+Enter"（押したキーの書き方は "shift+mod+Enter"）
  assert.deepEqual(captureStep(keyInput("Enter", { code: "Enter", metaKey: true, shiftKey: true }), send, true), { kind: "set", keys: ["mod+shift+Enter"] });
});

test("captureStep: 1〜9 をまとめて持つ項目は、修飾キーとどれかの数字で 9 つまとめて変え、数字のないキーは断る", () => {
  assert.deepEqual(captureStep(keyInput("£", { code: "Digit3", metaKey: true, altKey: true }), projectN, true), { kind: "set", keys: digitKeys("alt+mod") });
  assert.deepEqual(captureStep(keyInput("1", { code: "Digit1", ctrlKey: true }), projectN, true), { kind: "set", keys: digitKeys("ctrl") });
  assert.deepEqual(captureStep(keyInput("k", { code: "KeyK", metaKey: true }), projectN, true), { kind: "needDigit" });
  assert.deepEqual(captureStep(keyInput("0", { code: "Digit0", ctrlKey: true }), projectN, true), { kind: "needDigit" });
});

test("withChip・withoutChip: チップを差し替える・足す・外す（同じキーは先のものだけ。1〜9 のまとまりは 9 つ一緒）", () => {
  const chips = keyChipsOf(send, ["mod+n", "mod+t"], true);
  assert.deepEqual(withChip(chips, 1, ["mod+y"]), ["mod+n", "mod+y"]);
  assert.deepEqual(withChip(chips, null, ["mod+y"]), ["mod+n", "mod+t", "mod+y"]);
  assert.deepEqual(withChip(chips, 1, ["mod+N"]), ["mod+n"]);
  assert.deepEqual(withoutChip(chips, 0), ["mod+t"]);
  const digits = keyChipsOf(projectN, digitKeys("ctrl"), true);
  assert.deepEqual(withChip(digits, null, digitKeys("alt+mod")), [...digitKeys("ctrl"), ...digitKeys("alt+mod")]);
  assert.deepEqual(withChip(digits, 0, digitKeys("alt+mod")), digitKeys("alt+mod"));
  assert.deepEqual(withoutChip(digits, 0), []);
});

test("reassignChanges・reassignNotices: ぶつかったほかの操作からそのキーだけを外し（なければ「なし」）、外したキーを知らせる", () => {
  const sidebar = localKey({ id: "x.sidebar", title: "サイドバーの開閉", keys: ["mod+b", "mod+\\"], where: "欄" });
  const changes = reassignChanges(send, ["mod+b"], [{ entry: sidebar, keys: ["mod+B"], message: "" }, { entry: projectN, keys: digitKeys("ctrl"), message: "" }], { "x.n": [...digitKeys("ctrl"), ...digitKeys("alt+mod")] });
  assert.deepEqual(
    changes.map((change) => [change.entry.id, change.keys]),
    [
      ["x.sidebar", ["mod+\\"]],
      ["x.n", digitKeys("alt+mod")],
      ["x.send", ["mod+b"]],
    ],
  );
  // 既定に戻すときは null
  assert.equal(reassignChanges(send, null, [], {}).at(0)?.keys, null);
  assert.deepEqual(reassignNotices([{ entry: sidebar, keys: ["mod+b"], message: "" }, { entry: projectN, keys: digitKeys("ctrl"), message: "" }], true), ["「サイドバーの開閉」から ⌘B を外しました", "「n 番目」から ⌃1〜⌃9 を外しました"]);
});
