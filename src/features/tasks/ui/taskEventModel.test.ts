import assert from "node:assert/strict";
import { test } from "vitest";
import { eventText } from "./taskEventModel";

test("記録の文: 作った・取り込んだ・名前を変えた", () => {
  assert.equal(eventText({ kind: "created", from_inbox: "サイドバー/思いつき.md" }), "受け箱の「思いつき」からタスクにした");
  assert.equal(eventText({ kind: "created", from_inbox: null }), "タスクを作った");
  assert.equal(eventText({ kind: "imported", from_backup: true }), "控えから取り込んだ");
  assert.equal(eventText({ kind: "imported", from_backup: false }), "フォルダを取り込んだ");
  assert.equal(eventText({ kind: "renamed", from: "古い", to: "新しい" }), "名前を「古い」から「新しい」に変えた");
});

test("記録の文: 状態と取消の理由は、理由の 1 行目を添える", () => {
  assert.equal(eventText({ kind: "state", from: "considering", to: "ready", reason: null }), "状態を「検討中」から「実行待ち」にした");
  assert.equal(eventText({ kind: "state", from: "running", to: "cancelled", reason: "要らなくなった\n詳しくは…" }), "状態を「実行中」から「取消」にした（理由: 要らなくなった）");
  assert.equal(eventText({ kind: "cancel_reason", reason: "別の案にした" }), "取消の理由を直した（理由: 別の案にした）");
});

test("記録の文: チャットのつなぎと確かめの結果", () => {
  assert.equal(eventText({ kind: "chat_linked", chat_id: 1, title: "調べる" }), "チャット「調べる」をつないだ");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: false, left_project: false }), "チャット「調べる」を外した");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: true, left_project: false }), "チャット「調べる」をほかのタスクへつなぎ替えた");
  assert.equal(eventText({ kind: "chat_unlinked", chat_id: 1, title: "調べる", moved: false, left_project: true }), "チャット「調べる」をほかのプロジェクトへ移したので外れた");
  assert.equal(eventText({ kind: "proposal", proposal_id: 3, proposal: "confirm_steps", result: "accepted" }), "確かめ「タスク化する」を押した");
  assert.equal(eventText({ kind: "proposal", proposal_id: 3, proposal: "done", result: "rejected" }), "確かめ「済にする」をしないにした");
});
