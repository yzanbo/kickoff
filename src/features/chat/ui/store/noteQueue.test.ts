import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_QUEUE_STATE } from "@shared/chat/chatLive";
import { makeQueuedMessage } from "@shared/chat/testing";
import { noteQueueOf } from "./noteQueue";

const messages = [makeQueuedMessage("a"), makeQueuedMessage("c", { compact: true }), makeQueuedMessage("b")];

test("noteQueueOf: 圧縮・消去の行を除いて数え、ノートの準備か作業中で待っていれば自動で始まる", () => {
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note" }), { count: 2, start: "auto" });
  assert.deepEqual(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy" }), { count: 2, start: "auto" });
  assert.deepEqual(noteQueueOf(EMPTY_QUEUE_STATE), { count: 0, start: "other" });
});

test("noteQueueOf: 止めている・1 件目の前に線があれば、待つ理由が作業中でも止めていることにする。ほかの待ちは始まるとは言わない", () => {
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "busy", paused: true }).start, "stopped");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note", stops: [0] }).start, "stopped");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "note", stops: [1] }).start, "auto");
  assert.equal(noteQueueOf({ ...EMPTY_QUEUE_STATE, messages, waiting: "trust" }).start, "other");
});
