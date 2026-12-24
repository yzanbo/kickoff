import assert from "node:assert/strict";
import { test } from "vitest";
import { listTabMarksOf } from "./taskTabsModel";

const base = { screen: "candidates", open: 0, windowed: false, taskNumbers: [1, 2], highlighted: new Set<number>(), pending: 0, proposals: 0 } as const;
const kinds = (facts: Partial<Parameters<typeof listTabMarksOf>[0]>) => {
  const marks = listTabMarksOf({ ...base, ...facts });
  return { tasks: marks.tasks.map((m) => m.kind), candidates: marks.candidates.map((m) => m.kind) };
};

test("listTabMarksOf: 候補を見ている間は、「タスク」に取り込み待ちと、いま見えているチャットのタスクの印", () => {
  assert.deepEqual(kinds({}), { tasks: [], candidates: [] });
  assert.deepEqual(kinds({ highlighted: new Set([2]), pending: 1 }), { tasks: ["pending", "chat"], candidates: [] });
  // 一覧にないタスク（消えた・まだ届いていない）では出さない
  assert.deepEqual(kinds({ highlighted: new Set([9]) }).tasks, []);
  // 画面だけの別ウィンドウは、取り込み待ちだけ
  assert.deepEqual(kinds({ windowed: true, highlighted: new Set([2]), pending: 1 }).tasks, ["pending"]);
});

test("listTabMarksOf: 候補を見ている間、戻る 1 件があれば、それが見えているチャットのタスクのときだけチャットの印を出す", () => {
  assert.deepEqual(kinds({ open: 1, highlighted: new Set([2]), pending: 1 }).tasks, ["pending"]);
  assert.deepEqual(kinds({ open: 2, highlighted: new Set([2]) }).tasks, ["chat"]);
});

test("listTabMarksOf: タスクを見ている間は、「タスク候補」に確かめの印。見ているタブには出さない", () => {
  assert.deepEqual(kinds({ screen: "tasks", highlighted: new Set([2]), pending: 1, proposals: 2 }), { tasks: [], candidates: ["proposals"] });
  assert.deepEqual(kinds({ screen: "tasks" }).candidates, []);
  assert.deepEqual(kinds({ proposals: 2 }), { tasks: [], candidates: [] });
});

test("listTabMarksOf: 1 件の画面では、取り込み待ちと確かめの印（チャットの印は出さない）。検索の間は、両方の結果が見えているので出さない", () => {
  const all = { highlighted: new Set([2]), pending: 1, proposals: 2 };
  assert.deepEqual(kinds({ ...all, screen: "detail" }), { tasks: ["pending"], candidates: ["proposals"] });
  assert.deepEqual(kinds({ ...all, screen: "search" }), { tasks: [], candidates: [] });
});
