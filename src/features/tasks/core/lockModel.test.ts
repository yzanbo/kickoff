import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES } from "@shared/chat/chatTask";
import { aiLockRefusal, taskLockOf, type LockChatFacts } from "./lockModel";

const chat = (id: number, facts: Partial<LockChatFacts> = {}): LockChatFacts => ({
  id,
  name: `c${id}`,
  busy: false,
  answerWaiting: false,
  hasQueue: false,
  reservation: null,
  queuedForTask: false,
  ...facts,
});

test("ロック: 青の状態で、作業を頼まれたチャットか子孫が作業中のときだけ（青でない・頼まれたチャットがない・そのチャットと子孫のどれも作業中でなければ外れている）", () => {
  const busy = chat(1, { busy: true });
  for (const s of TASK_STATES) assert.equal(taskLockOf(s, busy, []) !== null, isAiTurnState(s), s);
  assert.equal(taskLockOf("implementing", null, []), null);
  assert.equal(taskLockOf("implementing", chat(1), [chat(2), chat(3)]), null);
});

test("ロック busy: 作業を頼まれたチャット自身が作業中ならそれ、でなければ作業中の子孫の名前を出し、そのチャットの送信待ちを持つ", () => {
  assert.deepEqual(taskLockOf("implementing", chat(1, { busy: true }), [chat(2, { busy: true, hasQueue: true })]), {
    kind: "busy",
    chat_id: 1,
    chat_name: "c1",
    has_queue: false,
  });
  assert.deepEqual(taskLockOf("implementing", chat(1, { hasQueue: true }), [chat(3), chat(2, { busy: true, hasQueue: true })]), {
    kind: "busy",
    chat_id: 2,
    chat_name: "c2",
    has_queue: true,
  });
});

test("ロック answer_waiting: 作業を頼まれたチャットか子孫がターンの中で答えを待っていれば、そのチャットの名前を出す", () => {
  const lock = taskLockOf("impl_reviewing", chat(1, { busy: true }), [chat(2, { busy: true, answerWaiting: true })]);
  assert.deepEqual(lock, { kind: "answer_waiting", chat_id: 2, chat_name: "c2", has_queue: false });
});

test("ロック queued: 作業を頼まれたチャットの送信待ちにこのタスクの依頼があり、そのチャットが作業中なら、回答待ちより先に知らせる", () => {
  const worker = chat(1, { busy: true, queuedForTask: true, hasQueue: true, answerWaiting: true });
  assert.deepEqual(taskLockOf("impl_reviewing", worker, []), { kind: "queued", chat_id: 1, chat_name: "c1", has_queue: true });
  // 作業を頼まれたチャットが作業中でなければ、送信待ちはすぐ送られるので queued にしない（子孫の作業中として知らせる）
  const idleWorker = chat(1, { queuedForTask: true });
  assert.equal(taskLockOf("impl_reviewing", idleWorker, [chat(2, { busy: true })])?.kind, "busy");
});

test("ロック中の外の AI への断り: 作業中のチャットの名前と ID と、次にどうするかを書く", () => {
  const text = aiLockRefusal({ kind: "busy", chat_id: 4, chat_name: "実装", has_queue: false });
  assert.match(text, /^チャット「実装」で AI が作業中です（チャット ID 4）。/);
  assert.match(text, /利用者に伝えて、終わるのを待つか止めてもらってください$/);
});
