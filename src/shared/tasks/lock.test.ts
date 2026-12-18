import assert from "node:assert/strict";
import { test } from "vitest";
import { lockAiNotice, lockAskNotice, lockChatLabel, lockMoveNotice, type TaskLock } from "./lock";

const lockOf = (kind: TaskLock["kind"], hasQueue = false): TaskLock => ({ kind, chat_id: 7, chat_name: "実装", has_queue: hasQueue });

test("ロックの知らせ: 人が移すとき・頼むとき・AI への断りを、種類ごとに同じチャットの書き方で出す", () => {
  const table = (["busy", "answer_waiting", "queued"] as const).map((kind) => [kind, lockMoveNotice(lockOf(kind)), lockAskNotice(lockOf(kind)), lockAiNotice(lockOf(kind))]);
  assert.deepEqual(table, [
    ["busy", "チャット「実装」で AI が作業中です。止めてから移せます", "チャット「実装」で AI が作業中です。止めてから頼めます", "チャット「実装」で AI が作業中です"],
    [
      "answer_waiting",
      "チャット「実装」の AI が返事を待っています。止めると移せます（答えると作業が続きます）",
      "チャット「実装」の AI が返事を待っています。答えると続きます",
      "チャット「実装」で AI が作業中です",
    ],
    [
      "queued",
      "チャット「実装」の送信待ちに入っています。送信待ちから消すと移せます",
      "チャット「実装」の送信待ちに入っています。送信待ちから消すと頼めます",
      "チャット「実装」で AI が作業中です",
    ],
  ]);
});

test("ロックの知らせ: 作業中のチャットに送信待ちがあれば、送信待ちを先に止めるよう添える（回答待ち・送信待ちの依頼は変えない）", () => {
  assert.equal(lockMoveNotice(lockOf("busy", true)), "チャット「実装」で AI が作業中です。送信待ちを止めてから止めると移せます");
  assert.equal(lockAskNotice(lockOf("busy", true)), "チャット「実装」で AI が作業中です。送信待ちを止めてから止めると頼めます");
  assert.equal(lockMoveNotice(lockOf("answer_waiting", true)), lockMoveNotice(lockOf("answer_waiting")));
  assert.equal(lockMoveNotice(lockOf("queued", true)), lockMoveNotice(lockOf("queued")));
});

test("ロックの知らせのチャットの名前: 16 文字までそのまま、長い名前は省いて「…」を付ける", () => {
  assert.equal(lockChatLabel({ chat_name: "あ".repeat(16) }), `チャット「${"あ".repeat(16)}」`);
  assert.equal(lockChatLabel({ chat_name: "あ".repeat(17) }), `チャット「${"あ".repeat(15)}…」`);
});
