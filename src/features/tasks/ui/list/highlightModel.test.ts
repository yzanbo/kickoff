import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { highlightedTaskNumbers, visibleChatIds } from "./highlightModel";

test("visibleChatIds: 中央のチャットを先に、右の欄の子チャットを ID の順に（中央と同じ ID は重ねない）", () => {
  assert.deepEqual(visibleChatIds(2, new Set([9, 3])), [2, 3, 9]);
  assert.deepEqual(visibleChatIds(2, new Set([2, 3])), [2, 3]);
  // チャットのない画面（ボードなど）は右の欄の子チャットだけ
  assert.deepEqual(visibleChatIds(null, new Set([5])), [5]);
  assert.deepEqual(visibleChatIds(null, new Set()), []);
});

test("highlightedTaskNumbers: 中央と右の欄で別のタスクなら両方。つながり方は問わず、タスクのないチャットは数えない", () => {
  const chats = [
    makeChat(2, { task: makeChatTask(1) }),
    makeChat(3, { parent_chat_id: 2, task: makeChatTask(2) }),
    makeChat(4, { parent_chat_id: 2, task: makeChatTask(1, "inherited") }),
    makeChat(5, { note_path: "タスク/0007_x/メモ.md", task: makeChatTask(7, "file") }),
    makeChat(6),
  ];
  assert.deepEqual([...highlightedTaskNumbers(chats, 1)].sort((a, b) => a - b), [1, 2, 7]);
});

test("highlightedTaskNumbers: アーカイブしたチャットも目立たせ、ほかのプロジェクトのチャットは番号が同じでも目立たせない", () => {
  const chats = [makeChat(11, { archived_at: "2026-11-19T03:00:00.000Z", task: makeChatTask(4) }), makeChat(9, { project_id: 2, task: makeChatTask(1) })];
  assert.deepEqual([...highlightedTaskNumbers(chats, 1)], [4]);
  assert.deepEqual([...highlightedTaskNumbers(chats, 2)], [1]);
  assert.equal(highlightedTaskNumbers([], 1).size, 0);
});
