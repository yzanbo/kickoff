// 起動できないときのダイアログの文とボタン
import assert from "node:assert/strict";
import { test } from "vitest";
import type { StartFailure } from "@/foundation/core/db/startFailure";
import { failureDialogOf, restoreInUseConfirm } from "./startFailureDialog";

const at = new Date(2026, 11, 21, 9, 5).getTime();
const make = (over: Partial<StartFailure>): StartFailure => ({ kind: "damaged", message: "file is not a database", offer: { name: "控え", at }, backupsUnusable: false, canUndo: false, ...over });
const labels = (f: StartFailure, starting = true) => failureDialogOf(f, starting)?.buttons.map((b) => b.label);

test("原因ごとに、選べるものだけをボタンに出す", () => {
  assert.deepEqual(labels(make({})), ["12/21 の控えに戻す", "終了"]);
  assert.deepEqual(labels(make({}), false), ["12/21 の控えに戻す", "あとで"]);
  assert.deepEqual(labels(make({ kind: "missing" })), ["12/21 の控えに戻す", "新しく始める", "終了"]);
  assert.deepEqual(labels(make({ kind: "missing", offer: null })), ["新しく始める", "終了"]);
  assert.deepEqual(labels(make({ kind: "restore", canUndo: true })), ["12/21 の控えに戻す", "戻す前のデータベースに戻す", "終了"]);
});

test("選べるものがなければ、いつもの「起動できません」に任せる", () => {
  assert.equal(failureDialogOf(make({ offer: null, backupsUnusable: true }), true), null);
  assert.equal(failureDialogOf(make({ kind: "migration", offer: null }), true), null);
});

test("控えに戻す前に、なくなるものと残るものを確かめる（DB がなければ、残すとは言わない）", () => {
  const dialog = failureDialogOf(make({}), true)!;
  assert.match(dialog.detail, /12\/21 9:05/);
  assert.match(dialog.detail, /file is not a database/);
  assert.match(dialog.buttons[0].confirm!.detail, /12\/21 9:05 の控えのあとの会話はなくなります/);
  assert.match(dialog.buttons[0].confirm!.detail, /別の名前で残します/);
  assert.doesNotMatch(failureDialogOf(make({ kind: "missing" }), true)!.buttons[0].confirm!.detail, /別の名前で残します/);
});

test("使っている最中に戻す前は、止めるものも書く", () => {
  assert.match(restoreInUseConfirm(at, 2).detail, /^作業中のチャット 2 件とターミナルを止めて戻します。\n12\/21 9:05 の控えのあとの会話はなくなります/);
  assert.match(restoreInUseConfirm(at, 0).detail, /^ターミナルを止めて戻します。/);
});
