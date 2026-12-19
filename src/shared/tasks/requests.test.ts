import assert from "node:assert/strict";
import { test } from "vitest";
import { droppedRequestNotice, movedWhileStoppedNote, staleRequestNotice } from "./requests";

test("依頼を外した知らせ: 古い依頼は番号だけ（印を読めなければタスク）、いまの依頼は合わなかったわけを添える", () => {
  assert.equal(staleRequestNotice(130), "0130 の古い依頼を、送信待ちから外しました");
  assert.equal(staleRequestNotice(null), "タスクの古い依頼を、送信待ちから外しました");
  assert.equal(droppedRequestNotice(7, "実装した作業場所と異なるため送信できません"), "0007 の依頼を、送信待ちから外しました（実装した作業場所と異なるため送信できません）");
});

test("止まっているあいだに移した知らせ: タスクの番号と移した先の状態の名前を入れる", () => {
  assert.equal(movedWhileStoppedNote(123, "impl_review_waiting"), "Kickoff からの知らせ（利用者の発言ではありません）: 止まっているあいだに、利用者がタスク 0123 を実装後レビュー待ちへ移しました。");
});
