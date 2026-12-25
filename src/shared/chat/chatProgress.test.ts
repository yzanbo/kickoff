import assert from "node:assert/strict";
import { test } from "vitest";
import { nearestProgress, progressText, ratioOf, type ChatTaskProgress } from "./chatProgress";
import { makeChat, makeChatTask } from "./testing";

const progress = (worker: number, depth: number): ChatTaskProgress => ({ checked: 6, total: 9, name: "実装 1 のステップ", worker_chat_id: worker, depth });
const chat = (id: number, p?: ChatTaskProgress | null) => makeChat(id, { task: makeChatTask(1, "direct", p === undefined ? {} : { progress: p }) });

test("ratioOf: 済んだ割合を 0〜1 に収め、数えるものがなければ null", () => {
  assert.equal(ratioOf(0, 9), 0);
  assert.equal(ratioOf(3, 9), 1 / 3);
  assert.equal(ratioOf(9, 9), 1);
  assert.equal(ratioOf(10, 9), 1);
  assert.equal(ratioOf(0, 0), null);
});

test("progressText: 何を数えているかと数を言い、先祖に出すときは子チャットの作業だと言う", () => {
  assert.equal(progressText(progress(1, 0)), "実装 1 のステップ 6/9");
  assert.equal(progressText(progress(1, 2)), "子チャットの作業: 実装 1 のステップ 6/9");
});

test("nearestProgress: 作業を頼まれたチャットがあればそれだけ、なければいちばん近い先祖だけに出す。別のタスクの作業には影響しない", () => {
  const ids = (chats: Parameters<typeof nearestProgress>[0]) => [...nearestProgress(chats).keys()];
  assert.deepEqual(ids([chat(1, progress(3, 2)), chat(2, progress(3, 1)), chat(3, progress(3, 0))]), [3]);
  assert.deepEqual(ids([chat(1, progress(3, 2)), chat(2, progress(3, 1))]), [2]);
  // 片方のタスクは頼まれたチャットそのもの、もう片方は親だけが並んでいる
  assert.deepEqual(ids([chat(3, progress(3, 0)), chat(10, progress(11, 1))]), [3, 10]);
  // 進みのないチャット・進みを知らない本体・タスクのないチャット
  assert.deepEqual(ids([chat(1, null), chat(2), makeChat(4)]), []);
});
