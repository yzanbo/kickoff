import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import {
  AI_TURN_ENTRY_NOTE,
  canAskReview,
  handMoveBlockReason,
  moveBlockReason,
  nextStateOf,
  proposalApplies,
  RESTORE_STATE,
  REVIEW_EXIT_ONLY,
  REVIEW_NOT_STARTED,
  reviewExitActionsOf,
  reviewExitBlockReason,
  startMoveOf,
  stepProgress,
} from "./flow";
import { makeTaskSummary } from "./testing";
import { TASK_MOVE_VIAS } from "./types";

test("人がメニュー・ドラッグで入れないのは AI の番（青）の 7 つだけ。完了・取消を含め、ほかはどこへでも入れる", () => {
  const blocked = TASK_STATES.filter((to) => handMoveBlockReason(to) !== null);
  assert.deepEqual(blocked, ["spec_reviewing", "spec_review_fixing", "impl_step_writing", "implementing", "impl_reviewing", "impl_review_fix_step_writing", "impl_review_fixing"]);
  assert.equal(handMoveBlockReason("implementing"), AI_TURN_ENTRY_NOTE);
  assert.equal(handMoveBlockReason("done"), null);
  assert.equal(handMoveBlockReason("cancelled"), null);
});

test("移し方: メニュー・ドラッグだけが青へ入れない（同じ理由の文）。知らせ・元に戻す・頼むボタンは青へも入れ、青でない状態へはどの移し方でも入れる", () => {
  const blocking = TASK_MOVE_VIAS.filter((via) => TASK_STATES.some((to) => moveBlockReason(to, via) !== null));
  assert.deepEqual(blocking, ["menu", "drag"]);
  for (const via of TASK_MOVE_VIAS) {
    for (const to of TASK_STATES) assert.equal(moveBlockReason(to, via), blocking.includes(via) && isAiTurnState(to) ? AI_TURN_ENTRY_NOTE : null, `${via}→${to}`);
  }
});

test("次へ（AI が作業を終えたときの移り先）は AI の番の状態だけにあり、どれも流れの先の状態", () => {
  const next = TASK_STATES.flatMap((s) => {
    const to = nextStateOf(s);
    return to === null ? [] : [`${s}→${to}`];
  });
  assert.deepEqual(next, [
    "spec_reviewing→spec_review_checking",
    "spec_review_fixing→spec_review_fixed",
    "impl_step_writing→implementing",
    "implementing→impl_review_waiting",
    "impl_reviewing→impl_review_checking",
    "impl_review_fix_step_writing→impl_review_fixing",
    "impl_review_fixing→impl_review_fixed",
  ]);
  for (const s of ["spec_writing", "impl_waiting", "impl_review_checking", "impl_review_fixed", "done", "cancelled"] as const) assert.equal(nextStateOf(s), null, s);
});

test("頼むと送る前に移す先は、実装待ち → 実装中と、実装後レビュー待ち・実装後レビュー修正済み → 実装後レビュー中だけ", () => {
  const moves = TASK_STATES.flatMap((s) => {
    const to = startMoveOf(s);
    return to === null ? [] : [`${s}→${to}`];
  });
  assert.deepEqual(moves, ["impl_waiting→implementing", "impl_review_waiting→impl_reviewing", "impl_review_fixed→impl_reviewing"]);
  assert.deepEqual(
    TASK_STATES.filter((s) => canAskReview(s)),
    ["impl_review_waiting", "impl_reviewing", "impl_review_fixed"],
  );
});

test("確かめは、いまの状態に合うときだけ押せる。戻す確かめは取消から仕様作成へ", () => {
  const task = (state: TaskState) => ({ task: { state }, candidate: null });
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("spec_writing")), true);
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("impl_waiting")), false);
  // 完了の確かめは前に出したものだけ（押せない。完了は AI も状態で移す）
  assert.equal(proposalApplies({ kind: "done" }, task("impl_review_checking")), false);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("impl_reviewing")), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("done")), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("cancelled")), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("cancelled")), true);
  assert.equal(proposalApplies({ kind: "restore" }, task("implementing")), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("done")), false);
  assert.equal(RESTORE_STATE, "spec_writing");
  // 前に出したステップの書き換えは、出せた状態（実装待ち・実装中）のあいだだけ押せる
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("implementing")), true);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("spec_writing")), false);
  assert.equal(proposalApplies({ kind: "candidate_done" }, { task: null, candidate: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "candidate_cancel", reason: "x" }, { task: null, candidate: { state: "done" } }), false);
  assert.equal(proposalApplies({ kind: "done" }, { task: null, candidate: null }), false);
});

test("ステップの進みは「チェックした数/全部」。ステップがなければ出さない", () => {
  assert.equal(stepProgress(5, 12), "5/12");
  assert.equal(stepProgress(0, 0), null);
});

test("人がレビュー中から抜けるのは、その側の確認へメニューで（回が始まってから）と、入る前の状態へ元に戻すで（中断）だけ", () => {
  const started = { started: true, back: "impl_review_waiting" as const };
  assert.equal(reviewExitBlockReason("impl_reviewing", "impl_review_checking", "menu", started), null);
  assert.equal(reviewExitBlockReason("impl_reviewing", "impl_review_checking", "menu", { ...started, started: false }), REVIEW_NOT_STARTED);
  assert.equal(reviewExitBlockReason("impl_reviewing", "impl_review_waiting", "undo", started), null);
  // 戻す先は状態の履歴の最後の行の from だけ。確認へもドラッグ・知らせでは移せず、ほかの側の確認へも移せない
  for (const [to, via] of [
    ["implementing", "undo"],
    ["impl_review_waiting", "menu"],
    ["impl_review_checking", "drag"],
    ["impl_review_checking", "notice"],
    ["done", "menu"],
    ["spec_review_checking", "menu"],
  ] as const) {
    assert.equal(reviewExitBlockReason("impl_reviewing", to, via, started), REVIEW_EXIT_ONLY, `${to} ${via}`);
  }
  assert.equal(reviewExitBlockReason("spec_reviewing", "spec_review_checking", "menu", { started: true, back: "spec_writing" }), null);
  // レビュー中でなければ、ここでは止めない
  assert.equal(reviewExitBlockReason("implementing", "done", "menu", started), null);
});

test("レビュー中の状態のメニューは「終えて確認にする」（回が始まってから）と「中断して戻す」だけ。戻す先が分からなければ流れの 1 つ前", () => {
  const task = makeTaskSummary(1, { state: "impl_reviewing", review_started: true, review_back_state: "implementing" });
  assert.deepEqual(reviewExitActionsOf(task), [
    { to: "impl_review_checking", via: "menu", label: "レビューを終えて、実装後レビュー確認にする" },
    { to: "implementing", via: "undo", label: "レビューを中断して、実装中に戻す" },
  ]);
  assert.deepEqual(reviewExitActionsOf({ ...task, state: "spec_reviewing", review_started: false, review_back_state: null }), [
    { to: "spec_writing", via: "undo", label: "レビューを中断して、仕様作成に戻す" },
  ]);
  assert.equal(reviewExitActionsOf(makeTaskSummary(1, { state: "impl_review_checking" })), null);
});
