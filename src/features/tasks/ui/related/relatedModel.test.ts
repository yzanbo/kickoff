import assert from "node:assert/strict";
import { test } from "vitest";
import { refRowPlace, relatedEnd, relatedTabTitle, relatedTitle } from "./relatedModel";

test("relatedTitle: 名前が分からない間は番号だけ", () => {
  assert.equal(relatedTitle(134, "一覧を直す"), "タスク 0134 の関連 — 一覧を直す");
  assert.equal(relatedTitle(134, null), "タスク 0134 の関連");
});

test("relatedTabTitle: タブの名前を先に出す。タブが届く前はタスクの番号だけ", () => {
  assert.equal(relatedTabTitle(134, "仕様.md"), "仕様.md — タスク 0134 の関連");
  assert.equal(relatedTabTitle(134, null), "タスク 0134 の関連");
});

test("refRowPlace: チャットとタスクは本体、ほかはタブ。見つからない・読めないものは押せない", () => {
  assert.equal(refRowPlace({ kind: "file", path: "a.ts" }, false), "tab");
  assert.equal(refRowPlace({ kind: "chat", chatId: 3 }, false), "main");
  assert.equal(refRowPlace({ kind: "task", projectId: null, number: 3 }, false), "main");
  assert.equal(refRowPlace({ kind: "file", path: "a.ts" }, true), "none");
  assert.equal(refRowPlace(null, false), "none");
});

test("relatedEnd: タスクが消えても、書きかけがあれば片付くまで閉じない", () => {
  assert.equal(relatedEnd(false, false), "open");
  assert.equal(relatedEnd(false, true), "open");
  assert.equal(relatedEnd(true, true), "notice");
  assert.equal(relatedEnd(true, false), "close");
});
