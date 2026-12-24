import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import type { TaskWait } from "@shared/tasks/waits";
import { initialForm, isUnchanged, openedWaitsOf, repickBlock, toggled, waitCandidatesOf, waitEdgesOf, waitsBodyOf, waitsMenuLabel, withoutGone } from "./waitsDialogModel";

const wait = (id: number, number: number, patch: Partial<TaskWait> = {}): TaskWait => ({ id, number, name: `タスク${number}`, state: "implementing", reason: null, created_at: "2026-12-01T00:00:00Z", ...patch });

test("waitsBodyOf: 変えたものだけを送る（触っていない・同じ理由・外す待ちの理由は入れない。新しい相手には共通の理由）", () => {
  const opened = [wait(1, 126, { reason: "同じ画面" }), wait(2, 143), wait(3, 150, { reason: "前の理由" })];
  assert.equal(isUnchanged(waitsBodyOf(opened, initialForm([]), false)), true);
  const form = { removed: [3], reasons: { 1: " 同じ画面 ", 2: "型が変わる", 3: "書いてから外した" }, picked: [160, 161], reason: " まとめて " };
  assert.deepEqual(waitsBodyOf(opened, form, false), {
    add: [
      { number: 160, reason: "まとめて" },
      { number: 161, reason: "まとめて" },
    ],
    remove: [3],
    reasons: [{ id: 2, reason: "型が変わる" }],
  });
  // 理由を空にしたら、理由なしに直す
  assert.deepEqual(waitsBodyOf(opened, { ...initialForm([]), reasons: { 1: "  " } }, false).reasons, [{ id: 1, reason: null }]);
});

test("waitsBodyOf: 待つ側が完了・取消なら、外すだけを送る", () => {
  const form = { removed: [1], reasons: { 2: "直した" }, picked: [160], reason: "" };
  assert.deepEqual(waitsBodyOf([wait(1, 126), wait(2, 143)], form, true), { add: [], remove: [1], reasons: [] });
});

test("toggled: あれば抜き、なければ後ろに足す（［相手を選び直す］は、その相手を外した形から始める）", () => {
  assert.deepEqual(toggled([1, 2], 1), [2]);
  assert.deepEqual(toggled([2], 1), [2, 1]);
  assert.deepEqual(waitsBodyOf([wait(1, 126), wait(2, 143)], initialForm([1]), false).remove, [1]);
});

test("waitCandidatesOf: もう付いている相手は出さず、自分・完了・取消・待ち合いになるタスクは理由を添える。完了・取消は探すと出る", () => {
  const tasks = [
    makeTaskSummary(1, { name: "待つ側", waits: [wait(1, 2)] }),
    makeTaskSummary(2, { name: "もう付いている" }),
    makeTaskSummary(3, { name: "待ち合い", waits: [wait(2, 1)] }),
    makeTaskSummary(4, { name: "選べる" }),
    makeTaskSummary(5, { name: "済んだ", state: "done" }),
    makeTaskSummary(6, { name: "やめた", state: "cancelled" }),
  ];
  const blocks = (query: string) => {
    const { shown, closedHidden } = waitCandidatesOf(tasks, 1, [wait(1, 2)], query);
    return { closedHidden, blocks: Object.fromEntries(shown.map((c) => [c.task.number, c.block])) };
  };
  assert.deepEqual(blocks(""), { closedHidden: 2, blocks: { 1: "自分自身は待てません", 3: "0003 が 0001 を待つ記録が残っています", 4: null } });
  assert.deepEqual(blocks("済んだ"), { closedHidden: 0, blocks: { 5: "もう完了しています" } });
  assert.deepEqual(blocks("0006"), { closedHidden: 0, blocks: { 6: "取消になっています" } });
});

test("選んだあとで変わった相手: 完了・取消になったら、探していなくても先頭に出して外せるようにする。消えたら選びから抜く", () => {
  const tasks = [makeTaskSummary(1), makeTaskSummary(4), makeTaskSummary(5, { state: "done" }), makeTaskSummary(6, { state: "cancelled" })];
  const { shown, closedHidden } = waitCandidatesOf(tasks, 1, [], "", [5]);
  assert.deepEqual([shown[0]?.task.number, shown[0]?.block, shown.length, closedHidden], [5, "もう完了しています", 3, 1]);
  const form = { ...initialForm([]), picked: [4, 9] };
  assert.deepEqual(withoutGone(form, tasks, []).picked, [4]);
  assert.equal(withoutGone({ ...form, picked: [4] }, tasks, []).picked.length, 1);
});

test("開いている間にほかで変わった待ち: 外された待ちは送らず候補から選び直せる。付いた相手は「もう付いています」で選べず、選びからも抜く", () => {
  const opened = [wait(1, 2, { reason: "前の理由" }), wait(2, 3), wait(3, 4)];
  // 0002 は残り、0003 は外され、0004 は外して付け直され、0005 が付いた
  const now = [wait(1, 2, { reason: "AI の理由" }), wait(8, 4), wait(9, 5, { reason: "AI の理由" })];
  const tasks = [makeTaskSummary(1, { waits: now }), ...[2, 3, 4, 5].map((n) => makeTaskSummary(n))];
  const { kept, lost } = openedWaitsOf(opened, [2, 3]);
  assert.deepEqual([kept.map((w) => w.id), lost.map((w) => w.id)], [[1], [2, 3]]);
  // もうないと確かめるまでは、付いているものとして外す差分に入れる
  assert.deepEqual(waitsBodyOf(openedWaitsOf(opened, []).kept, initialForm([2]), false).remove, [2]);
  // 比べる元は開いたときのまま（触っていない理由は送らない）
  assert.deepEqual(waitsBodyOf(kept, { ...initialForm([2]), reasons: { 3: "外された待ちの理由" } }, false), { add: [], remove: [], reasons: [] });
  const candidates = waitCandidatesOf(tasks, 1, kept, "").shown;
  assert.deepEqual(Object.fromEntries(candidates.map((c) => [c.task.number, c.block])), { 1: "自分自身は待てません", 3: null, 4: "もう付いています", 5: "もう付いています" });
  assert.deepEqual(withoutGone({ ...initialForm([]), picked: [3, 5] }, tasks, now).picked, [3]);
});

test("repickBlock: 外したあと選び直せないのは、完了・取消・見つからない相手", () => {
  const edges = waitEdgesOf([makeTaskSummary(1, { waits: [wait(1, 2)] })]);
  assert.equal(repickBlock(1, wait(1, 2), edges), null);
  assert.equal(repickBlock(1, wait(1, 2, { state: "done" }), edges), "もう完了しています");
  assert.equal(repickBlock(1, wait(1, 2, { name: null, state: null }), edges), "見つかりません");
});

test("waitsMenuLabel: 記録があれば「直す」、完了・取消で記録がなければ出さない", () => {
  assert.equal(waitsMenuLabel({ state: "design_checking", waits: [] }), "完了待ちを付ける…");
  assert.equal(waitsMenuLabel({ state: "design_checking", waits: [wait(1, 2, { state: "done" })] }), "完了待ちを直す…");
  assert.equal(waitsMenuLabel({ state: "done", waits: [wait(1, 2)] }), "完了待ちを直す…");
  assert.equal(waitsMenuLabel({ state: "cancelled", waits: [] }), null);
});
