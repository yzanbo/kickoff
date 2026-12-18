import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { createTurnNotes } from "./turnNotes";

const notesOver = (states: Map<string, TaskState>) => createTurnNotes((projectId, number) => states.get(`${projectId}:${number}`) ?? null);

test("作業の終わりの通知の行: AI が黄の 6 つ・完了・取消へ移したタスクを「〇〇にしました」と添える。読んだら忘れ、チャットごとに分ける", () => {
  const moves: [number, TaskState][] = [
    [1, "spec_review_checking"],
    [2, "spec_review_fixed"],
    [3, "impl_waiting"],
    [95, "impl_review_waiting"],
    [7, "impl_review_checking"],
    [8, "impl_review_fixed"],
    [9, "done"],
    [123, "cancelled"],
  ];
  const states = new Map<string, TaskState>([...moves.map(([n, s]): [string, TaskState] => [`1:${n}`, s]), ["2:3", "implementing"]]);
  const notes = notesOver(states);
  for (const [n, s] of moves) notes.moved(10, 1, n, s);
  notes.moved(11, 2, 3, "implementing");
  assert.deepEqual(notes.noteOf(10)?.split("\n"), [
    "タスク 0001 を仕様レビュー確認にしました",
    "タスク 0002 を仕様レビュー修正済みにしました",
    "タスク 0003 を実装待ちにしました",
    "タスク 0095 を実装後レビュー待ちにしました",
    "タスク 0007 を実装後レビュー確認にしました",
    "タスク 0008 を実装後レビュー修正済みにしました",
    "タスク 0009 を完了にしました",
    "タスク 0123 を取消にしました",
  ]);
  assert.equal(notes.noteOf(10), null);
  assert.equal(notes.noteOf(11), null);
});

test("作業の終わりの通知の行: 同じ作業で紫・青へ移したら前に覚えた分を消す。人が動かした・消したタスクは添えない", () => {
  const states = new Map<string, TaskState>([
    ["1:1", "impl_review_waiting"],
    ["1:4", "impl_review_checking"],
  ]);
  const notes = notesOver(states);
  // 実装後レビュー待ちにしたあと、同じ作業で実装後レビュー中（青）へ・仕様作成（紫）へ
  notes.moved(10, 1, 1, "impl_review_waiting");
  notes.moved(10, 1, 1, "impl_reviewing");
  assert.equal(notes.noteOf(10), null);
  notes.moved(10, 1, 1, "impl_review_waiting");
  notes.moved(10, 1, 1, "spec_writing");
  assert.equal(notes.noteOf(10), null);
  // 実装後レビュー確認にしたが、終わるまでに人が完了にした・消した
  notes.moved(10, 1, 2, "impl_review_checking");
  notes.moved(10, 1, 3, "impl_review_checking");
  states.set("1:2", "done");
  assert.equal(notes.noteOf(10), null);
  // チャットを消したら忘れる
  notes.moved(12, 1, 4, "impl_review_checking");
  notes.forget(12);
  assert.equal(notes.noteOf(12), null);
});

test("作業の終わりの通知の行: ステップ作成の状態でステップを書き、そのまま終えたら「ステップを書きました」。ほかの状態の書き込み・青へ進めた・人が動かしたら添えない", () => {
  const states = new Map<string, TaskState>([
    ["1:1", "impl_step_writing"],
    ["1:2", "impl_review_fix_step_writing"],
    ["1:3", "implementing"],
    ["1:4", "impl_waiting"],
    ["1:5", "impl_review_waiting"],
    ["1:6", "impl_step_writing"],
  ]);
  const notes = notesOver(states);
  notes.wroteSteps(10, 1, 1, "impl_step_writing");
  notes.wroteSteps(10, 1, 2, "impl_review_fix_step_writing");
  assert.equal(notes.noteOf(10), "タスク 0001 のステップを書きました\nタスク 0002 のステップを書きました");
  // ステップ作成でない状態の書き込みは覚えない
  notes.wroteSteps(10, 1, 3, "implementing");
  assert.equal(notes.noteOf(10), null);
  // 書いたあとに実装中（青）へ進めたら消し、実装待ち（黄）へ移したら移したほうを添える
  notes.wroteSteps(11, 1, 1, "impl_step_writing");
  notes.moved(11, 1, 1, "implementing");
  assert.equal(notes.noteOf(11), null);
  notes.wroteSteps(11, 1, 4, "impl_step_writing");
  notes.moved(11, 1, 4, "impl_waiting");
  assert.equal(notes.noteOf(11), "タスク 0004 を実装待ちにしました");
  // 人の番へ移したあとの、ステップ作成でない状態の書き込みは、移した分を消さない
  notes.moved(12, 1, 5, "impl_review_waiting");
  notes.wroteSteps(12, 1, 5, "impl_review_waiting");
  assert.equal(notes.noteOf(12), "タスク 0005 を実装後レビュー待ちにしました");
  // 作業の終わりまでに人が実装中へ進めていたら添えない
  notes.wroteSteps(13, 1, 6, "impl_step_writing");
  states.set("1:6", "implementing");
  assert.equal(notes.noteOf(13), null);
});
