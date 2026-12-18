import assert from "node:assert/strict";
import { test } from "vitest";
import { droppedRequestNotice, staleRequestNotice } from "./requests";

test("依頼を外した知らせ: 古い依頼は番号だけ（印を読めなければタスク）、いまの依頼は合わなかったわけを添える", () => {
  assert.equal(staleRequestNotice(130), "0130 の古い依頼を、送信待ちから外しました");
  assert.equal(staleRequestNotice(null), "タスクの古い依頼を、送信待ちから外しました");
  assert.equal(droppedRequestNotice(7, "実装した作業場所と異なるため送信できません"), "0007 の依頼を、送信待ちから外しました（実装した作業場所と異なるため送信できません）");
});
