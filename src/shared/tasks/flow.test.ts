import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { aiCanMove, canCancel, canMove, opensNewRound, proposalApplies, restoreTarget, startMoveOf, stepProgress } from "./flow";

test("人が移せるのは流れの順と取消・戻すだけ。完了はレビュー待ちか確認待ちから", () => {
  const moves = TASK_STATES.flatMap((from) => TASK_STATES.filter((to) => canMove(from, to)).map((to) => `${from}→${to}`));
  assert.deepEqual(moves, [
    "considering→ready",
    "considering→cancelled",
    "ready→running",
    "ready→cancelled",
    "running→review_waiting",
    "running→cancelled",
    "review_waiting→considering",
    "review_waiting→reviewing",
    "review_waiting→done",
    "review_waiting→cancelled",
    "reviewing→confirming",
    "reviewing→cancelled",
    "confirming→considering",
    "confirming→review_fixing",
    "confirming→done",
    "confirming→cancelled",
    "review_fixing→review_waiting",
    "review_fixing→cancelled",
    "done→considering",
    "done→confirming",
    "cancelled→considering",
  ]);
  assert.deepEqual(
    TASK_STATES.filter((s) => canCancel(s)),
    ["considering", "ready", "running", "review_waiting", "reviewing", "confirming", "review_fixing"],
  );
});

test("AI が聞かずに移せるのは、始める・終えた・頼まれた戻しだけ（実行待ちにする・完了・取消・取消から戻すのは人）", () => {
  const aiMoves = TASK_STATES.flatMap((from) => TASK_STATES.filter((to) => aiCanMove(from, to)).map((to) => `${from}→${to}`));
  assert.deepEqual(aiMoves, [
    "ready→running",
    "running→review_waiting",
    "review_waiting→considering",
    "review_waiting→reviewing",
    "reviewing→confirming",
    "confirming→considering",
    "review_fixing→review_waiting",
    "done→considering",
    "done→confirming",
  ]);
  // AI が移せるのは、人も移せる先だけ
  for (const m of aiMoves) {
    const [from, to] = m.split("→") as [TaskState, TaskState];
    assert.ok(canMove(from, to), m);
  }
});

test("頼むと送る前に移す先は、実行待ち → 実行中・レビュー待ち → レビュー中だけ。戻す確かめは取消 → 検討中だけ", () => {
  assert.deepEqual(
    TASK_STATES.map((s) => startMoveOf(s)),
    [null, "running", null, "reviewing", null, null, null, null, null],
  );
  assert.equal(restoreTarget("cancelled"), "considering");
  assert.equal(restoreTarget("done"), null);
  assert.equal(restoreTarget("running"), null);
});

test("確かめは、いまの状態に合うときだけ押せる", () => {
  const task = (state: TaskState, confirmed = false) => ({ task: { state, steps_confirmed_at: confirmed ? "2026-12-01T00:00:00.000Z" : null }, candidate: null });
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("considering")), true);
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("ready", true)), false);
  // 完了の確かめは前に出したものだけ（押せない。完了にするのは人）
  assert.equal(proposalApplies({ kind: "done" }, task("confirming", true)), false);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("reviewing", true)), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("done", true)), false);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("ready", true)), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("cancelled")), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("cancelled")), true);
  assert.equal(proposalApplies({ kind: "restore" }, task("running", true)), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("done", true)), false);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("running", true)), true);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("considering")), false);
  assert.equal(proposalApplies({ kind: "candidate_done" }, { task: null, candidate: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "candidate_cancel", reason: "x" }, { task: null, candidate: { state: "done" } }), false);
  assert.equal(proposalApplies({ kind: "done" }, { task: null, candidate: null }), false);
});

test("新しい回: レビュー待ち・確認待ち・完了から検討中へ戻すときだけ作り、取消から戻すとき・ほかの移り方では作らない", () => {
  const opens = TASK_STATES.filter((from) => opensNewRound(from, "considering"));
  assert.deepEqual(opens, ["review_waiting", "confirming", "done"]);
  assert.equal(opensNewRound("cancelled", "considering"), false);
  assert.equal(opensNewRound("done", "confirming"), false);
  assert.equal(opensNewRound("considering", "ready"), false);
});

test("ステップの進みは「チェックした数/全部」。ステップがなければ出さない", () => {
  assert.equal(stepProgress(5, 12), "5/12");
  assert.equal(stepProgress(0, 0), null);
});
