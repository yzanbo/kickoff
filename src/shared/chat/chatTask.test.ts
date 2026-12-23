import assert from "node:assert/strict";
import { test } from "vitest";
import {
  compareTasks,
  isAiTurnState,
  shortTaskStateLabel,
  TASK_PHASES,
  TASK_STATE_LABELS,
  TASK_STATES,
  taskNumberLabel,
  taskPhaseOf,
  taskTitle,
  taskTurnOf,
  type TaskState,
} from "./chatTask";

test("一覧の並び: 流れの順（仕様 → 実装 → 実装後レビュー → 完了確認 → 完了 → 取消）。中は番号の小さい順、完了・取消は新しい順", () => {
  const t = (number: number, state: TaskState, at = "2026-12-01T00:00:00.000Z") => ({ number, state, state_changed_at: at });
  const list = [
    t(5, "spec_writing"),
    t(3, "done", "2026-12-01T00:00:00.000Z"),
    t(10, "implementing"),
    t(2, "implementing"),
    t(7, "cancelled"),
    t(4, "done", "2026-12-05T00:00:00.000Z"),
    t(9, "impl_waiting"),
    t(13, "impl_review_checking"),
    t(12, "impl_reviewing"),
    t(11, "impl_review_waiting"),
    t(14, "spec_review_checking"),
    t(15, "impl_review_fixed"),
    t(16, "done_checking"),
    t(6, "done_checking"),
  ].sort(compareTasks);
  assert.deepEqual(
    list.map((x) => x.number),
    [5, 14, 9, 2, 10, 11, 12, 13, 15, 6, 16, 4, 3, 7],
  );
});

test("大グループ: 仕様 5・設計 2・実装 3・レビュー 6・完了確認・完了・取消。流れの順に並び、大グループの順と食い違わない", () => {
  const counts = TASK_PHASES.map((phase) => TASK_STATES.filter((s) => taskPhaseOf(s) === phase).length);
  assert.deepEqual(counts, [5, 2, 3, 6, 1, 1, 1]);
  const phaseOrder = TASK_STATES.map((s) => TASK_PHASES.indexOf(taskPhaseOf(s)));
  assert.deepEqual(phaseOrder, [...phaseOrder].sort((a, b) => a - b));
  assert.equal(taskPhaseOf("impl_review_fixed"), "review");
  assert.equal(taskPhaseOf("impl_step_writing"), "impl");
  assert.equal(taskPhaseOf("design_checking"), "design");
});

test("誰の番: 仕様作成は人と AI・AI の番（青）は「〜中」と「〜ステップ作成」の 8 つ・人の番は 8 つ・完了と取消は別の色", () => {
  const of = (turn: ReturnType<typeof taskTurnOf>) => TASK_STATES.filter((s) => taskTurnOf(s) === turn);
  assert.deepEqual(of("both"), ["spec_writing"]);
  assert.deepEqual(of("ai"), ["spec_reviewing", "spec_review_fixing", "design_writing", "impl_step_writing", "implementing", "impl_reviewing", "impl_review_fix_step_writing", "impl_review_fixing"]);
  assert.deepEqual(of("human"), ["spec_review_checking", "spec_review_fixed", "design_checking", "impl_waiting", "impl_review_waiting", "impl_review_checking", "impl_review_fixed", "done_checking"]);
  assert.deepEqual(of("done"), ["done"]);
  assert.deepEqual(of("cancelled"), ["cancelled"]);
  assert.deepEqual(TASK_STATES.filter(isAiTurnState), of("ai"));
});

test("taskNumberLabel: ほかのプロジェクトと区別が要る所はプロジェクトの名前を前に付け、なければ番号だけ", () => {
  assert.equal(taskNumberLabel(63, "kickoff"), "kickoff 0063");
  assert.equal(taskNumberLabel(1, "共通"), "共通 0001");
  assert.equal(taskNumberLabel(63, null), "0063");
  assert.equal(taskNumberLabel(63, ""), "0063");
});

test("taskTitle: 4 桁にそろえた番号に名前を続け、プロジェクトの名前は付けない", () => {
  assert.equal(taskTitle({ number: 63, name: "ツールパネルでタスクを管理する" }), "0063 ツールパネルでタスクを管理する");
  assert.equal(taskTitle({ number: 12345, name: "長い番号" }), "12345 長い番号");
});

test("状態のチップとバッジの名前: 長い名前だけ末尾を「…」にし、省いても、どの状態かを見分けられる", () => {
  assert.equal(shortTaskStateLabel(TASK_STATE_LABELS.impl_review_fix_step_writing), "実装後レビュー修正ス…");
  // 「実装後レビュー修正済み」までは省かない
  assert.deepEqual(
    TASK_STATES.filter((s) => shortTaskStateLabel(TASK_STATE_LABELS[s]) !== TASK_STATE_LABELS[s]),
    ["impl_review_fix_step_writing"],
  );
  assert.equal(new Set(TASK_STATES.map((s) => shortTaskStateLabel(TASK_STATE_LABELS[s]))).size, TASK_STATES.length);
  // タスク候補の「完了」「取消」など、ほかの名前も同じ決まり
  assert.equal(shortTaskStateLabel("完了"), "完了");
});
