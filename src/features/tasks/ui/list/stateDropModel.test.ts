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

test("stateDropOf: 検討中からは実行待ち（ステップの確定）と取消だけ。ほかは流れを飛ばすので落とせない", () => {
  assert.deepEqual(drops("considering"), {
    considering: "self",
    ready: "ok:confirm",
    running: "blocked",
    review_waiting: "blocked",
    reviewing: "blocked",
    confirming: "blocked",
    review_fixing: "blocked",
    done: "blocked",
    cancelled: "ok:cancel",
  });
});

test("stateDropOf: ステップがなければ実行待ちへは落とせず、状態のメニューと同じ理由を出す", () => {
  assert.deepEqual(stateDropOf(makeTaskSummary(1, { state: "considering", steps_total: 0 }), "ready"), { kind: "blocked", reason: NEED_STEPS });
});

test("stateDropOf: レビュー待ちからは完了（確かめる）・検討中へ戻す・取消へも落とせる", () => {
  assert.deepEqual(drops("review_waiting"), {
    considering: "ok:move",
    ready: "blocked",
    running: "blocked",
    review_waiting: "self",
    reviewing: "ok:move",
    confirming: "blocked",
    review_fixing: "blocked",
    done: "ok:done",
    cancelled: "ok:cancel",
  });
});

test("stateDropOf: 完了からは確認待ちと検討中だけ、取消からは検討中だけ", () => {
  const ok = (state: TaskState) => Object.entries(drops(state)).flatMap(([to, v]) => (v.startsWith("ok") ? [to] : []));
  assert.deepEqual(ok("done"), ["considering", "confirming"]);
  assert.deepEqual(ok("cancelled"), ["considering"]);
});

test("draggedTaskOf: この一覧のプロジェクトの、一覧にある番号だけを返す", () => {
  const tasks = [makeTaskSummary(3), makeTaskSummary(5)];
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 5 })?.number, 5);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 2, number: 5 }), null);
  assert.equal(draggedTaskOf(tasks, 1, { projectId: 1, number: 9 }), null);
  assert.equal(draggedTaskOf(tasks, 1, null), null);
});

test("stateGroupsFor: 運んでいる間だけ、空の状態も流れの順に出す（中のタスクはそのまま）", () => {
  const running = { state: "running" as const, tasks: [makeTaskSummary(2, { state: "running" })] };
  assert.deepEqual(stateGroupsFor([running], false), [running]);
  const shown = stateGroupsFor([running], true);
  assert.deepEqual(
    shown.map((g) => g.state),
    [...TASK_STATES],
  );
  assert.equal(shown.find((g) => g.state === "running"), running);
  assert.equal(shown.find((g) => g.state === "done")?.tasks.length, 0);
});
