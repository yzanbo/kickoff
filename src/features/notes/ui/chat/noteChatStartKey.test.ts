import assert from "node:assert/strict";
import { test } from "vitest";
import { isStaleStartKey, isStartKeyUnder, keepsStartDraft, movedStartKey, noteChatStartKey } from "./noteChatStartKey";

test("noteChatStartKey: プロジェクトとノートのパスのキー（パスに : があってもプロジェクトは先頭の数）", () => {
  assert.equal(noteChatStartKey(3, "a/b.md"), "3:a/b.md");
  assert.equal(isStartKeyUnder(noteChatStartKey(3, "x:y.md"), 3, "x:y.md"), true);
});

test("movedStartKey: 動かしたノート・フォルダの中の書きかけだけを、動かした先（別のプロジェクトへも）に付け替える", () => {
  const move = { projectId: 1, from: "メモ", to: "資料/メモ", toProjectId: 1 };
  assert.equal(movedStartKey("1:メモ", move), "1:資料/メモ");
  assert.equal(movedStartKey("1:メモ/案.md", move), "1:資料/メモ/案.md");
  // 名前が前だけ同じ・別のプロジェクトのものは付け替えない
  assert.equal(movedStartKey("1:メモ帳.md", move), null);
  assert.equal(movedStartKey("2:メモ/案.md", move), null);
  assert.equal(movedStartKey("壊れた", move), null);
  assert.equal(movedStartKey("1:案.md", { projectId: 1, from: "案.md", to: "案.md", toProjectId: 9 }), "9:案.md");
});

test("isStartKeyUnder: ゴミ箱に入れたノート・フォルダの中か、消したプロジェクトのすべてか", () => {
  assert.equal(isStartKeyUnder("1:メモ/案.md", 1, "メモ"), true);
  assert.equal(isStartKeyUnder("1:メモ帳.md", 1, "メモ"), false);
  assert.equal(isStartKeyUnder("1:どこでも.md", 1), true);
  assert.equal(isStartKeyUnder("12:どこでも.md", 1), false);
  assert.equal(isStartKeyUnder(":x.md", 0), false);
});

test("isStaleStartKey: そのプロジェクトの、一覧にないノートの書きかけだけ（Kickoff の外で動かした・消した分）", () => {
  const keys = ["1:ある.md", "1:外で消した.md", "2:外で消した.md", "壊れた"];
  assert.deepEqual(keys.filter((key) => isStaleStartKey(key, 1, new Set(["ある.md"]))), ["1:外で消した.md"]);
  assert.deepEqual(keys.filter((key) => isStaleStartKey(key, 3, new Set())), []);
});

test("keepsStartDraft: 最初の指示の書きかけは、AI に見せないノートへ入れたときだけ付け替えずに消す（ノートのチャットを持てないため）", () => {
  assert.equal(keepsStartDraft("notes"), true);
  assert.equal(keepsStartDraft("ai_hidden"), false);
});
