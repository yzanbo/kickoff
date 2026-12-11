import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { createTurnNotes } from "./turnNotes";

test("作業の終わりの通知の行: AI が人の番（レビュー待ち・確認待ち）へ移したタスクだけ。読んだら忘れ、チャットごとに分ける", () => {
  const states = new Map<string, TaskState>([
    ["1:95", "review_waiting"],
    ["1:7", "confirming"],
    ["2:3", "running"],
  ]);
  const notes = createTurnNotes((projectId, number) => states.get(`${projectId}:${number}`) ?? null);
  notes.moved(10, 1, 95, "review_waiting");
  notes.moved(10, 1, 7, "confirming");
  notes.moved(11, 2, 3, "running");
  assert.equal(notes.noteOf(10), "タスク 0095 はレビュー待ちです\nタスク 0007 は確認待ちです");
  assert.equal(notes.noteOf(10), null);
  assert.equal(notes.noteOf(11), null);
});

test("作業の終わりの通知の行: 同じ作業で人の番の外へ移した・人が動かした・消したタスクは添えない", () => {
  const states = new Map<string, TaskState>([["1:1", "reviewing"]]);
  const notes = createTurnNotes((projectId, number) => states.get(`${projectId}:${number}`) ?? null);
  // レビュー待ちにしたあと、同じ作業でレビュー中へ
  notes.moved(10, 1, 1, "review_waiting");
  notes.moved(10, 1, 1, "reviewing");
  assert.equal(notes.noteOf(10), null);
  // 確認待ちにしたが、終わるまでに人が完了にした・消した
  notes.moved(10, 1, 2, "confirming");
  notes.moved(10, 1, 3, "confirming");
  states.set("1:2", "done");
  assert.equal(notes.noteOf(10), null);
  notes.moved(12, 1, 4, "confirming");
  notes.forget(12);
  states.set("1:4", "confirming");
  assert.equal(notes.noteOf(12), null);
});
