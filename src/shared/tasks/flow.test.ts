import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { AI_TURN_ENTRY_NOTE, canAskReview, handMoveBlockReason, moveBlockReason, nextStateOf, proposalApplies, RESTORE_STATE, startMoveOf, stepProgress, stepsConfirmed } from "./flow";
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
  const task = (state: TaskState, confirmed = false) => ({ task: { state, steps_confirmed_at: confirmed ? "2026-12-01T00:00:00.000Z" : null }, candidate: null });
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("spec_writing")), true);
  assert.equal(proposalApplies({ kind: "confirm_steps" }, task("impl_waiting", true)), false);
  // 完了の確かめは前に出したものだけ（押せない。完了は AI も状態で移す）
  assert.equal(proposalApplies({ kind: "done" }, task("impl_review_checking", true)), false);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("impl_reviewing", true)), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("done", true)), true);
  assert.equal(proposalApplies({ kind: "cancel", reason: "要らない" }, task("cancelled")), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("cancelled")), true);
  assert.equal(proposalApplies({ kind: "restore" }, task("implementing", true)), false);
  assert.equal(proposalApplies({ kind: "restore" }, task("done", true)), false);
  assert.equal(RESTORE_STATE, "spec_writing");
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("implementing", true)), true);
  assert.equal(proposalApplies({ kind: "edit_steps", remove: [1], replace: [] }, task("spec_writing")), false);
  assert.equal(proposalApplies({ kind: "candidate_done" }, { task: null, candidate: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "candidate_cancel", reason: "x" }, { task: null, candidate: { state: "done" } }), false);
  assert.equal(proposalApplies({ kind: "done" }, { task: null, candidate: null }), false);
});

test("実行のリストの確定は、仕様作成のあいだだけ効かない（記録は消さずに残し、ほかの状態へ移ればまた効く）", () => {
  const at = "2026-12-01T00:00:00.000Z";
  assert.deepEqual(
    TASK_STATES.filter((state) => !stepsConfirmed({ state, steps_confirmed_at: at })),
    ["spec_writing"],
  );
  assert.equal(
    TASK_STATES.some((state) => stepsConfirmed({ state, steps_confirmed_at: null })),
    false,
  );
});

test("ステップの進みは「チェックした数/全部」。ステップがなければ出さない", () => {
  assert.equal(stepProgress(5, 12), "5/12");
  assert.equal(stepProgress(0, 0), null);
});
