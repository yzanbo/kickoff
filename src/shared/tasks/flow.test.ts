import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { aiCanMove, canMove, compareTasks, proposalApplies, restoreTarget, stepProgress } from "./flow";

test("人が移せるのは流れの順と取消・戻すだけ。AI が聞かずに移せるのは実行待ち → 実行中だけ", () => {
  const moves = TASK_STATES.flatMap((from) => TASK_STATES.filter((to) => canMove(from, to)).map((to) => `${from}→${to}`));
  assert.deepEqual(moves, ["considering→ready", "considering→cancelled", "ready→running", "ready→cancelled", "running→done", "running→cancelled", "done→running", "cancelled→considering"]);
  const aiMoves = TASK_STATES.flatMap((from) => TASK_STATES.filter((to) => aiCanMove(from, to)).map((to) => `${from}→${to}`));
  assert.deepEqual(aiMoves, ["ready→running"]);
  assert.equal(restoreTarget("done"), "running");
  assert.equal(restoreTarget("cancelled"), "considering");
  assert.equal(restoreTarget("running"), null);
});

test("一覧の並び: 実行中 → 実行待ち → 検討中 → 済 → 取消。中は番号の小さい順、済・取消は新しい順", () => {
  const t = (number: number, state: TaskState, at = "2026-12-01T00:00:00.000Z") => ({ number, state, state_changed_at: at });
  const list = [
    t(5, "considering"),
    t(3, "done", "2026-12-01T00:00:00.000Z"),
    t(10, "running"),
    t(2, "running"),
    t(7, "cancelled"),
    t(4, "done", "2026-12-05T00:00:00.000Z"),
    t(9, "ready"),
  ].sort(compareTasks);
  assert.deepEqual(
    list.map((x) => x.number),
    [2, 10, 9, 5, 4, 3, 7],
  );
});

test("確かめは、いまの状態に合うときだけ押せる", () => {
  const task = (state: TaskState, confirmed = false) => ({ task: { state, steps_confirmed_at: confirmed ? "2026-12-01T00:00:00.000Z" : null }, inbox: null });
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("considering")), true);
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("ready", true)), false);
  assert.equal(proposalApplies({ kind: "done" }, task("running", true)), true);
  assert.equal(proposalApplies({ kind: "done" }, task("done", true)), false);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("ready", true)), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("cancelled")), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("cancelled")), true);
  assert.equal(proposalApplies({ kind: "restore" }, task("running", true)), false);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("running", true)), true);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("considering")), false);
  assert.equal(proposalApplies({ kind: "inbox_done" }, { task: null, inbox: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "inbox_cancel", reason: "x" }, { task: null, inbox: { state: "done" } }), false);
  assert.equal(proposalApplies({ kind: "done" }, { task: null, inbox: null }), false);
});

test("ステップの進みは「チェックした数/全部」。ステップがなければ出さない", () => {
  assert.equal(stepProgress(5, 12), "5/12");
  assert.equal(stepProgress(0, 0), null);
});
