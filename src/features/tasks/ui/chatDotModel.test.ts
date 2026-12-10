import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { AgentState, Chat } from "@shared/chat/types";
import { chatStatesTip, taskChatStates } from "./chatDotModel";

test("行の点の状態: タスクごとに 3 種類のつながりを集め、アーカイブしたものとつながっていないものは数えない", () => {
  const states: Record<number, AgentState> = { 1: "running", 2: "unread", 3: "needs_input", 4: "read", 5: "failed", 6: "running" };
  const stateOf = (chat: Chat) => states[chat.id] ?? "read";
  const map = taskChatStates(
    [
      makeChat(1, { task: makeChatTask(7) }),
      makeChat(2, { task: makeChatTask(7, "inherited") }),
      makeChat(3, { task: makeChatTask(7, "file") }),
      makeChat(4, { task: makeChatTask(8) }),
      makeChat(5, { task: makeChatTask(7), archived_at: "2026-12-01T00:00:00Z" }),
      makeChat(6),
    ],
    stateOf,
  );
  assert.deepEqual([...map.entries()], [
    [7, ["running", "unread", "needs_input"]],
    [8, ["read"]],
  ]);
});

test("点に乗せた文: 状態ごとの数を全体の並び（作業中 → 回答待ち → 未読 → 既読 → 失敗）で", () => {
  assert.equal(chatStatesTip(["unread", "running", "failed", "unread", "needs_input"]), "チャット 5 件（作業中 1・回答待ち 1・未読 2・失敗 1）");
  assert.equal(chatStatesTip(["read"]), "チャット 1 件（既読 1）");
});
