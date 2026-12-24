import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { DONE_ENTRY_NOTE, REVIEW_EXIT_ONLY } from "@shared/tasks/flow";
import type { TaskLock } from "@shared/tasks/lock";
import { makeTaskSummary } from "@shared/tasks/testing";
import { draggedTaskOf, phaseGroupsFor, stateDropOf } from "./stateDropModel";

/** 状態ごとの扱いを「種類:操作の種類」で並べる（落とせない理由は文の有無だけ） */
const drops = (state: TaskState) =>
  Object.fromEntries(
    TASK_STATES.map((to) => {
      const d = stateDropOf(makeTaskSummary(1, { state }), to);
      return [to, d.kind === "ok" ? `ok:${d.action.kind}` : d.kind === "blocked" ? (d.reason === null ? "blocked" : "blocked:reason") : "self"];
    }),
  );

test("stateDropOf: 仕様作成からは、AI の番（青）のほかへ落とせる。実装待ちへはそのまま移し、取消は理由を聞く。完了の見出しへ落とすと完了確認にする", () => {
  assert.deepEqual(drops("spec_writing"), {
    spec_writing: "self",
    spec_reviewing: "blocked",
    spec_review_checking: "ok:move",
    spec_review_fixing: "blocked",
    spec_review_fixed: "ok:move",
    design_writing: "blocked",
    design_checking: "ok:move",
    impl_waiting: "ok:move",
    impl_step_writing: "blocked",
    implementing: "blocked",
    impl_review_waiting: "ok:move",
    impl_reviewing: "blocked",
    impl_review_checking: "ok:move",
    impl_review_fix_step_writing: "blocked",
    impl_review_fixing: "blocked",
    impl_review_fixed: "ok:move",
    done_checking: "ok:move",
    done: "ok:move",
    cancelled: "ok:cancel",
  });
  const onDone = stateDropOf(makeTaskSummary(1, { state: "spec_writing" }), "done");
  assert.equal(onDone.kind === "ok" && onDone.action.to, "done_checking");
  // もう完了確認にいれば、画面から完了にするよう理由を出す
  assert.deepEqual(stateDropOf(makeTaskSummary(1, { state: "done_checking" }), "done"), { kind: "blocked", reason: DONE_ENTRY_NOTE });
});

test("stateDropOf: ステップがなくても仕様作成から実装待ちへ落とせる（ステップの確定は実装中に入ったとき）", () => {
  const drop = stateDropOf(makeTaskSummary(1, { state: "spec_writing", steps_total: 0 }), "impl_waiting");
  assert.deepEqual(drop.kind === "ok" && [drop.action.kind, drop.action.disabled], ["move", null]);
});

test("stateDropOf: AI の番（青）の見出しは、どこから運んでも薄くするだけ（理由の文は出さない）。完了・取消からも人の番へは戻せる", () => {
  const blocked = (state: TaskState) => Object.entries(drops(state)).flatMap(([to, v]) => (v === "blocked" ? [to] : []));
  const ai = ["spec_reviewing", "spec_review_fixing", "design_writing", "impl_step_writing", "implementing", "impl_reviewing", "impl_review_fix_step_writing", "impl_review_fixing"];
  assert.deepEqual(blocked("implementing"), ai.filter((s) => s !== "implementing"));
  assert.deepEqual(blocked("done"), ai);
  assert.deepEqual(blocked("cancelled"), ai);
  assert.equal(drops("cancelled").spec_writing, "ok:move");
});

test("stateDropOf: レビュー中のタスクはどこへも落とせない（抜けるのは状態のメニューだけなので、理由の文を出す）", () => {
  for (const state of ["spec_reviewing", "impl_reviewing"] as const) {
    const values = Object.entries(drops(state)).filter(([to]) => to !== state);
    assert.ok(values.every(([, v]) => v === "blocked:reason"));
  }
});

test("stateDropOf: ロック中のタスクは、どの見出し（人の番・完了・取消も）へも落とせず、作業中のチャットの知らせを出す。レビュー中の理由より先に見る", () => {
  const lock: TaskLock = { kind: "busy", chat_id: 7, chat_name: "実装", has_queue: false };
  const notice = "チャット「実装」で AI が作業中です。止めてから移せます";
  const implementing = makeTaskSummary(1, { state: "implementing", lock });
  const reviewing = makeTaskSummary(1, { state: "impl_reviewing", review_started: true, review_back_state: "impl_review_waiting", lock });
  for (const task of [implementing, reviewing]) {
    for (const to of TASK_STATES) assert.deepEqual(stateDropOf(task, to), to === task.state ? { kind: "self" } : { kind: "blocked", reason: notice });
  }
  // ロックが外れれば、いつもの扱い（実装中からは人の番へ移せ、レビュー中はレビューの理由）
  assert.equal(stateDropOf({ ...implementing, lock: null }, "impl_review_waiting").kind, "ok");
  assert.deepEqual(stateDropOf({ ...reviewing, lock: null }, "done"), { kind: "blocked", reason: REVIEW_EXIT_ONLY });
});

test("draggedTaskOf: この一覧のプロジェクトの、一覧にある番号だけを返す", () => {
  const tasks = [makeTaskSummary(3), makeTaskSummary(5)];
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 5 })?.number, 5);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 2, number: 5 }), null);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 9 }), null);
  assert.equal(draggedTaskOf(tasks, 1, null), null);
});

test("phaseGroupsFor: all なら、タスクがなくても全部の大グループと中の全部の状態を流れの順に出す（中のタスクはそのまま。完了確認・完了・取消は状態 1 つ）", () => {
  const implementing = { state: "implementing" as const, tasks: [makeTaskSummary(2, { state: "implementing" })] };
  const impl = { phase: "impl" as const, states: [implementing] };
  assert.deepEqual(phaseGroupsFor([impl], false), [impl]);
  const shown = phaseGroupsFor([impl], true);
  assert.deepEqual(
    shown.map((p) => [p.phase, p.states.map((g) => g.state)]),
    [
      ["spec", ["spec_writing", "spec_reviewing", "spec_review_checking", "spec_review_fixing", "spec_review_fixed"]],
      ["design", ["design_writing", "design_checking"]],
      ["impl", ["impl_waiting", "impl_step_writing", "implementing"]],
      ["review", ["impl_review_waiting", "impl_reviewing", "impl_review_checking", "impl_review_fix_step_writing", "impl_review_fixing", "impl_review_fixed"]],
      ["done_checking", ["done_checking"]],
      ["done", ["done"]],
      ["cancelled", ["cancelled"]],
    ],
  );
  assert.deepEqual(shown.flatMap((p) => p.states.map((g) => g.state)), [...TASK_STATES]);
  assert.equal(shown.find((p) => p.phase === "impl")?.states.find((g) => g.state === "implementing"), implementing);
  assert.equal(shown.find((p) => p.phase === "done")?.states[0]?.tasks.length, 0);
  // タスクが 1 つもなくても 7 つの大グループと 19 の状態がそろう
  assert.deepEqual(phaseGroupsFor([], true).flatMap((p) => p.states.map((g) => g.state)), [...TASK_STATES]);
  assert.deepEqual(phaseGroupsFor([], false), []);
});
