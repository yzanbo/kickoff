import assert from "node:assert/strict";
import { test } from "vitest";
import { actionLabel, footerHint, keepsPage, rowActions } from "./rowModel";

const open = () => {};
const chat = { openInWindow: open, recent: { kind: "chat", id: "1", projectId: 1 } };
const command = { keyCommand: "chat.new", recent: { kind: "command", id: "chat.new", projectId: null } };

test("rowActions: 開くはいつも、別ウィンドウ・キーを付ける・最近開いたものから消すは、できる行だけ", () => {
  assert.deepEqual(rowActions(chat, { inRecents: true }), ["open", "openInWindow", "forget"]);
  // 打って見つけた行には「最近開いたものから消す」を出さない
  assert.deepEqual(rowActions(chat, { inRecents: false }), ["open", "openInWindow"]);
  // 操作の行は別ウィンドウで開けず、キーを付けられる
  assert.deepEqual(rowActions(command, { inRecents: false }), ["open", "bindKey"]);
  // 開いたものを指さない行（チャット内の文言など）は消す項目がない
  assert.deepEqual(rowActions({ openInWindow: open }, { inRecents: true }), ["open", "openInWindow"]);
  // 選んでも閉じない行（「もっと見る」）はメニューを出さない
  assert.deepEqual(rowActions({ stay: true }, { inRecents: true }), []);
});

test("footerHint: 別ウィンドウで開ける行だけ ⌘Enter を出し、Enter の名前は行が決める（省けば「開く」）", () => {
  assert.deepEqual(footerHint({ openInWindow: open }), { pick: "開く", openInWindow: true });
  assert.deepEqual(footerHint({ pickLabel: "実行" }), { pick: "実行", openInWindow: false });
  assert.equal(footerHint(undefined), null);
});

test("actionLabel: 「開く」は Enter と同じ名前（操作の行は「実行」）、ほかの項目は決まった名前", () => {
  assert.equal(actionLabel("open", {}), "開く");
  assert.equal(actionLabel("open", { pickLabel: "実行" }), "実行");
  assert.equal(actionLabel("bindKey", { pickLabel: "実行" }), "キーを付ける");
});

test("keepsPage: 別ウィンドウで開く・上に重ねて開く行だけ、下に開いているものを残す（別ウィンドウで開けない行の ⌘Enter は Enter と同じ）", () => {
  assert.equal(keepsPage(chat, { inWindow: false }), false);
  assert.equal(keepsPage(chat, { inWindow: true }), true);
  assert.equal(keepsPage({}, { inWindow: true }), false);
  assert.equal(keepsPage({ overDialog: true }, { inWindow: false }), true);
});
