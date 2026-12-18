import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { makeTaskSummary } from "@shared/tasks/testing";
import { NEED_STEPS } from "@/features/tasks/ui/taskStateModel";
import { draggedTaskOf, stateDropOf, stateGroupsFor } from "./stateDropModel";

/** 状態ごとの扱いを「種類:操作の種類」で並べる（落とせない理由は文の有無だけ） */
const drops = (state: TaskState, steps_total = 1) =>
  Object.fromEntries(
    TASK_STATES.map((to) => {
      const d = stateDropOf(makeTaskSummary(1, { state, steps_total }), to);
      return [to, d.kind === "ok" ? `ok:${d.action.kind}` : d.kind === "blocked" ? (d.reason === null ? "blocked" : "blocked:reason") : "self"];
    }),
  );

test("stateDropOf: 仕様作成からは、AI の番（青）のほかへ落とせる。実装待ちへはステップの確定、取消は理由を聞く", () => {
  assert.deepEqual(drops("spec_writing"), {
    spec_writing: "self",
    spec_reviewing: "blocked",
    spec_review_checking: "ok:move",
    spec_review_fixing: "blocked",
    spec_review_fixed: "ok:move",
    impl_waiting: "ok:confirm",
    impl_step_writing: "blocked",
    implementing: "blocked",
    impl_review_waiting: "ok:move",
    impl_reviewing: "blocked",
    impl_review_checking: "ok:move",
    impl_review_fix_step_writing: "blocked",
    impl_review_fixing: "blocked",
    impl_review_fixed: "ok:move",
    done: "ok:done",
    cancelled: "ok:cancel",
  });
});

test("stateDropOf: ステップがなければ仕様作成から実装待ちへは落とせず、状態のメニューと同じ理由を出す", () => {
  assert.deepEqual(stateDropOf(makeTaskSummary(1, { state: "spec_writing", steps_total: 0 }), "impl_waiting"), { kind: "blocked", reason: NEED_STEPS });
});

test("stateDropOf: AI の番（青）の見出しは、どこから運んでも薄くするだけ（理由の文は出さない）。完了・取消からも人の番へは戻せる", () => {
  const blocked = (state: TaskState) => Object.entries(drops(state)).flatMap(([to, v]) => (v === "blocked" ? [to] : []));
  const ai = ["spec_reviewing", "spec_review_fixing", "impl_step_writing", "implementing", "impl_reviewing", "impl_review_fix_step_writing", "impl_review_fixing"];
  assert.deepEqual(blocked("implementing"), ai.filter((s) => s !== "implementing"));
  assert.deepEqual(blocked("done"), ai);
  assert.deepEqual(blocked("cancelled"), ai);
  assert.equal(drops("cancelled").spec_writing, "ok:move");
});

test("draggedTaskOf: この一覧のプロジェクトの、一覧にある番号だけを返す", () => {
  const tasks = [makeTaskSummary(3), makeTaskSummary(5)];
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 5 })?.number, 5);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 2, number: 5 }), null);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 9 }), null);
  assert.equal(draggedTaskOf(tasks, 1, null), null);
});

test("stateGroupsFor: 運んでいる間だけ、空の状態も流れの順に出す（中のタスクはそのまま）", () => {
  const implementing = { state: "implementing" as const, tasks: [makeTaskSummary(2, { state: "implementing" })] };
  assert.deepEqual(stateGroupsFor([implementing], false), [implementing]);
  const shown = stateGroupsFor([implementing], true);
  assert.deepEqual(
    shown.map((g) => g.state),
    [...TASK_STATES],
  );
  assert.equal(shown.find((g) => g.state === "implementing"), implementing);
  assert.equal(shown.find((g) => g.state === "done")?.tasks.length, 0);
});
