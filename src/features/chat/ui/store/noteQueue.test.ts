import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_QUEUE_STATE, type QueueState } from "@shared/chat/chatLive";
import { newReservation, type MoveReservation } from "@shared/chat/reservation";
import { makeQueuedMessage } from "@shared/chat/testing";
import { noteQueueOf } from "./noteQueue";

const messages = [makeQueuedMessage("a"), makeQueuedMessage("c", { compact: true }), makeQueuedMessage("b")];

test("noteQueueOf: 圧縮・消去の行を除いて数え、ノートの準備か作業中で待っていれば自動で始まる", () => {
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note" }), { count: 2, start: "auto", blocked: false });
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy" }), { count: 2, start: "auto", blocked: false });
  assert.deepEqual(noteQueueOf(EMPTY_QUEUE_STATE), { count: 0, start: "other", blocked: false });
});

test("noteQueueOf: 止めている・1 件目の前に線があれば、待つ理由が作業中でも止めていることにする。ほかの待ちは始まるとは言わない", () => {
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy", paused: true }).start, "stopped");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note", stops: [0] }).start, "stopped");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note", stops: [1] }).start, "auto");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "trust" }).start, "other");
});

test("noteQueueOf: 通信・使用枠の回復を待つ間は、コアが paused を立てていても、利用者が止めたことにしない", () => {
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "recovery", paused: true }), { count: 2, start: "other", blocked: true });
});

test("noteQueueOf: 止まった作業を再開している間だけ止めているなら、終われば始まる。起動したときの確かめに答えるまでは、作業が終わっても始まらない", () => {
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy", paused: true, paused_until_end: true }), { count: 2, start: "auto", blocked: false });
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy", restart_held: true }), { count: 2, start: "other", blocked: true });
});

test("noteQueueOf: これから足す指示は、止めている・途中に線がある・ほかの待ちのとき、自動では送られない", () => {
  const blocked = (patch: Partial<QueueState>) => noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note", ...patch }).blocked;
  assert.equal(blocked({}), false);
  assert.equal(blocked({ stops: [1] }), true);
  assert.equal(blocked({ paused: true }), true);
  assert.equal(blocked({ waiting: "hold" }), true);
  // 送信待ちが空でも、止めてあれば足した指示は送られない
  assert.equal(blocked({ messages: [], waiting: null, paused: true }), true);
});

test("noteQueueOf: 人の答えを待つ予約の後ろに足す指示は、作業が終わっても送られない。いまの作業が終われば動く予約の後ろなら送られる", () => {
  const move = (patch: Partial<MoveReservation>) => makeQueuedMessage("移る", { move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/w", carry: false, new_chat: false, move_only: false }), ...patch } });
  const blocked = (patch: Partial<MoveReservation>, queue: Partial<QueueState> = {}) => noteQueueOf({ ...EMPTY_QUEUE_STATE, messages: [move(patch)], waiting: "busy", ...queue }).blocked;
  assert.deepEqual([blocked({ wait: "stopped" }), blocked({ wait: "stopped" }, { reserved_follows: true }), blocked({})], [true, false, false]);
  const start = (patch: Partial<MoveReservation>, queue: Partial<QueueState> = {}) => noteQueueOf({ ...EMPTY_QUEUE_STATE, messages: [move(patch), ...messages], waiting: "busy", ...queue }).start;
  assert.deepEqual([start({ wait: "stopped" }), start({ wait: "failed" }), start({ wait: "stopped" }, { reserved_follows: true }), start({})], ["other", "other", "auto", "auto"]);
  // ［移って始める］を押して準備を待つ予約は、止めてあっても始まる
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages: [move({ start_pressed: true })], waiting: "note", paused: true }).start, "auto");
});
