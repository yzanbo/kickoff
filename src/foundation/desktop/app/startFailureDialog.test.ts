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
  assert.deepEqual(labels(make({ kind: "fresh", offer: null, canUndo: true })), ["始める前のデータベースに戻す", "終了"]);
  // 壊れていて、使える控えが 1 つもない
  assert.deepEqual(labels(make({ offer: null })), ["新しく始める", "終了"]);
});

test("選べるものがなければ、いつもの「起動できません」に任せる", () => {
  assert.equal(failureDialogOf(make({ kind: "migration", offer: null }), true), null);
  assert.equal(failureDialogOf(make({ kind: "busy", offer: null }), true), null);
});

test("なくなるものと残るものを 1 つ目に書き、確かめるのは、控えに戻せるのに新しく始めるときだけ", () => {
  const dialog = failureDialogOf(make({}), true)!;
  assert.match(dialog.detail, /12\/21 9:05 の控えのあとの会話はなくなります/);
  assert.match(dialog.detail, /壊れたデータベースは、別の名前で残します/);
  assert.match(dialog.detail, /file is not a database/);
  assert.deepEqual(dialog.buttons.map((b) => b.confirm), [null, null]);

  const missing = failureDialogOf(make({ kind: "missing" }), true)!;
  assert.doesNotMatch(missing.detail, /別の名前で残/);
  assert.deepEqual(missing.buttons.map((b) => b.confirm?.message ?? null), [null, "新しく始めますか？", null]);

  const none = failureDialogOf(make({ offer: null, backupsUnusable: true }), true)!;
  assert.match(none.detail, /どれも使えません。\n新しく始めると、チャットや設定が何もない状態で始めます/);
  assert.match(none.detail, /壊れたデータベースも、別の名前で残します/);
  assert.deepEqual(none.buttons.map((b) => b.confirm), [null, null]);
});

test("見出しは、控えに戻したあとの失敗と、新しく始めたあとの失敗を分ける", () => {
  assert.match(failureDialogOf(make({ kind: "restore" }), true)!.message, /^控えに戻しましたが/);
  assert.match(failureDialogOf(make({ kind: "fresh" }), true)!.message, /^新しく始めましたが/);
});

test("使っている最中に戻す前は、止めるものも書く", () => {
  assert.match(restoreInUseConfirm(at, 2).detail, /^作業中のチャット 2 件とターミナルを止めて戻します。\n12\/21 9:05 の控えのあとの会話はなくなります/);
  assert.match(restoreInUseConfirm(at, 0).detail, /^ターミナルを止めて戻します。/);
});
