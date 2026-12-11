// タスクのブランチの名前: 初めの名前・AI の案・ワークツリーと重ねない
import assert from "node:assert/strict";
import { test } from "vitest";
import { aiTaskBranch, taskBranchBase, unusedBranch } from "./branches";

test("AI の案は task/0095- のあとに付け、案が同じ番号で始まっていれば重ねない。空なら null", () => {
  assert.equal(taskBranchBase(95), "task/0095");
  assert.equal(aiTaskBranch(95, "chat-and-task"), "task/0095-chat-and-task");
  assert.equal(aiTaskBranch(95, "0095-chat-and-task"), "task/0095-chat-and-task");
  assert.equal(aiTaskBranch(95, "95-chat"), "task/0095-chat");
  assert.equal(aiTaskBranch(95, "950-plan"), "task/0095-950-plan");
  assert.equal(aiTaskBranch(95, "0095"), null);
  assert.equal(aiTaskBranch(95, ""), null);
});

test("ワークツリーが使っている名前なら -2・-3 を付ける", () => {
  assert.equal(unusedBranch("task/0095-chat", ["main", null]), "task/0095-chat");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat"]), "task/0095-chat-2");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat", "task/0095-chat-2"]), "task/0095-chat-3");
});
