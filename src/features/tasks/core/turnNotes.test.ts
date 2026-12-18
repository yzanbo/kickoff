import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { createTurnNotes } from "./turnNotes";

test("作業の終わりの通知の行: AI が人の番（実装後レビュー待ち・実装後レビュー確認・実装後レビュー修正済み）へ移したタスクだけ。読んだら忘れ、チャットごとに分ける", () => {
  const states = new Map<string, TaskState>([
    ["1:95", "impl_review_waiting"],
    ["1:7", "impl_review_checking"],
    ["1:8", "impl_review_fixed"],
    ["2:3", "implementing"],
  ]);
  const notes = createTurnNotes((projectId, number) => states.get(`${projectId}:${number}`) ?? null);
  notes.moved(10, 1, 95, "impl_review_waiting");
  notes.moved(10, 1, 7, "impl_review_checking");
  notes.moved(10, 1, 8, "impl_review_fixed");
  notes.moved(11, 2, 3, "implementing");
  assert.equal(notes.noteOf(10), "タスク 0095 は実装後レビュー待ちです\nタスク 0007 は実装後レビュー確認です\nタスク 0008 は実装後レビュー修正済みです");
  assert.equal(notes.noteOf(10), null);
  assert.equal(notes.noteOf(11), null);
});

test("作業の終わりの通知の行: 同じ作業で人の番の外へ移した・人が動かした・消したタスクは添えない", () => {
  const states = new Map<string, TaskState>([["1:1", "impl_reviewing"]]);
  const notes = createTurnNotes((projectId, number) => states.get(`${projectId}:${number}`) ?? null);
  // 実装後レビュー待ちにしたあと、同じ作業で実装後レビュー中へ
  notes.moved(10, 1, 1, "impl_review_waiting");
  notes.moved(10, 1, 1, "impl_reviewing");
  assert.equal(notes.noteOf(10), null);
  // 実装後レビュー確認にしたが、終わるまでに人が完了にした・消した
  notes.moved(10, 1, 2, "impl_review_checking");
  notes.moved(10, 1, 3, "impl_review_checking");
  states.set("1:2", "done");
  assert.equal(notes.noteOf(10), null);
  notes.moved(12, 1, 4, "impl_review_checking");
  notes.forget(12);
  states.set("1:4", "impl_review_checking");
  assert.equal(notes.noteOf(12), null);
});
