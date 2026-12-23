import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import {
  AI_TURN_ENTRY_NOTE,
  DONE_ENTRY_NOTE,
  doneEntryBlockReason,
  handMoveBlockReason,
  isStepsWrittenMove,
  moveBlockReason,
  nextStateOf,
  proposalApplies,
  REVIEW_EXIT_ONLY,
  REVIEW_NOT_STARTED,
  reviewExitActionsOf,
  reviewExitBlockReason,
  stepProgress,
  workFinishOf,
} from "./flow";
import { isStepWritingState, workListOf } from "./steps";
import { makeTaskSummary } from "./testing";
import { TASK_MOVE_VIAS, type ProposalPayload } from "./types";

test("人がメニュー・ドラッグで入れないのは AI の番（青）の 8 つと完了だけ。完了確認・取消を含め、ほかはどこへでも入れる", () => {
  const blocked = TASK_STATES.filter((to) => handMoveBlockReason(to) !== null);
  assert.deepEqual(blocked, ["spec_reviewing", "spec_review_fixing", "design_writing", "impl_step_writing", "implementing", "impl_reviewing", "impl_review_fix_step_writing", "impl_review_fixing", "done"]);
  assert.equal(handMoveBlockReason("implementing"), AI_TURN_ENTRY_NOTE);
  assert.equal(handMoveBlockReason("done"), DONE_ENTRY_NOTE);
  assert.equal(handMoveBlockReason("done_checking"), null);
  assert.equal(handMoveBlockReason("cancelled"), null);
});

test("移し方: メニュー・ドラッグだけが青と完了へ入れない（同じ理由の文）。知らせ・元に戻す・頼むボタンは青へも入れ、ほかの状態へはどの移し方でも入れる", () => {
  const blocking = TASK_MOVE_VIAS.filter((via) => TASK_STATES.some((to) => moveBlockReason(to, via) !== null));
  assert.deepEqual(blocking, ["menu", "drag"]);
  for (const via of TASK_MOVE_VIAS) {
    for (const to of TASK_STATES) assert.equal(moveBlockReason(to, via), blocking.includes(via) ? handMoveBlockReason(to) : null, `${via}→${to}`);
  }
});

test("完了へ入れるのは、完了確認からの片付けの最後・取消を完了へ戻す・完了のタスクのレビューの中断だけ", () => {
  for (const from of TASK_STATES) {
    assert.equal(doneEntryBlockReason({ by: "closing", from }), from === "done_checking" ? null : DONE_ENTRY_NOTE, from);
    assert.equal(doneEntryBlockReason({ by: "undo", from, back: "done" }), from === "cancelled" ? null : DONE_ENTRY_NOTE, from);
    assert.equal(doneEntryBlockReason({ by: "interrupt", back: from }), from === "done" ? null : DONE_ENTRY_NOTE, from);
  }
  assert.equal(doneEntryBlockReason({ by: "undo", from: "cancelled", back: null }), DONE_ENTRY_NOTE);
  assert.equal(doneEntryBlockReason({ by: "other" }), DONE_ENTRY_NOTE);
});

test("次へ（AI が作業を終えたときの移り先）は AI の番の状態だけにあり、どれも流れの先の状態", () => {
  const next = TASK_STATES.flatMap((s) => {
    const to = nextStateOf(s);
    return to === null ? [] : [`${s}→${to}`];
  });
  assert.deepEqual(next, [
    "spec_reviewing→spec_review_checking",
    "spec_review_fixing→spec_review_fixed",
    "design_writing→design_checking",
    "impl_step_writing→implementing",
    "implementing→impl_review_waiting",
    "impl_reviewing→impl_review_checking",
    "impl_review_fix_step_writing→impl_review_fixing",
    "impl_review_fixing→impl_review_fixed",
  ]);
  for (const s of ["spec_writing", "design_checking", "impl_waiting", "impl_review_checking", "impl_review_fixed", "done_checking", "done", "cancelled"] as const) assert.equal(nextStateOf(s), null, s);
});

test("ステップ作成から書き終えて進む先（次の状態）は、同じ種類のリストの作業中。ほかの移しは、ステップ作成からの続きにしない", () => {
  for (const s of TASK_STATES.filter(isStepWritingState)) {
    const to = nextStateOf(s);
    assert.ok(to !== null, s);
    assert.deepEqual(workListOf(to), { kind: workListOf(s)?.kind, stage: "working" }, s);
    assert.equal(isStepsWrittenMove(s, to), true, s);
  }
  assert.equal(isStepsWrittenMove("impl_waiting", "implementing"), false);
  assert.equal(isStepsWrittenMove("impl_review_checking", "impl_review_fixing"), false);
  assert.equal(isStepsWrittenMove("impl_review_fix_step_writing", "implementing"), false);
  assert.equal(isStepsWrittenMove("implementing", "impl_review_waiting"), false);
});

test("確かめは、つなぎ替えはタスクがあるあいだ、タスク候補の完了・取消はまだ完了・取消にしていない候補だけ押せる。なくした種類（状態の確かめ・ステップを変える）はいつも押せない", () => {
  const task = (state: TaskState) => ({ task: { state }, candidate: null });
  for (const state of TASK_STATES) assert.equal(proposalApplies({ kind: "relink_chat", chat_id: 1 }, task(state)), true, state);
  assert.equal(proposalApplies({ kind: "relink_chat", chat_id: 1 }, { task: null, candidate: null }), false);
  assert.equal(proposalApplies({ kind: "candidate_done" }, { task: null, candidate: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "candidate_cancel", reason: "x" }, { task: null, candidate: { state: "open" } }), true);
  assert.equal(proposalApplies({ kind: "candidate_cancel", reason: "x" }, { task: null, candidate: { state: "done" } }), false);
  assert.equal(proposalApplies({ kind: "candidate_done" }, { task: null, candidate: { state: "cancelled" } }), false);
  // 前に出せた状態でも押せない（状態は AI が聞かずに移し、チェックのないステップは聞かずに直すので、確かめを種類ごとなくした）
  const retired: [ProposalPayload, TaskState][] = [
    [{ kind: "confirm_steps" }, "spec_writing"],
    [{ kind: "edit_steps", remove: [1], replace: [] }, "implementing"],
    [{ kind: "done" }, "impl_review_checking"],
    [{ kind: "cancel", reason: "要らない" }, "impl_reviewing"],
    [{ kind: "restore" }, "cancelled"],
  ];
  for (const [payload, state] of retired) assert.equal(proposalApplies(payload, task(state)), false, payload.kind);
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

test("作業が全部済んだか: 実装中はステップ、仕様レビュー修正中は ☑ の付いた指摘、実装後レビュー修正中は両方を見て、次の状態へ移す", () => {
  type Counts = Partial<Record<"steps_total" | "steps_checked" | "fix_selected_total" | "fix_selected_done", number>>;
  const finish = (state: TaskState, counts: Counts = {}) => workFinishOf(makeTaskSummary(1, { state, ...counts }));
  // 決まりのある状態は 3 つだけ（ほかの状態は、レビューの観点やステップが全部済んでも作業の終わりにしない）
  assert.deepEqual(
    TASK_STATES.filter((s) => finish(s) !== null),
    ["spec_review_fixing", "implementing", "impl_review_fixing"],
  );
  assert.deepEqual(finish("implementing", { steps_total: 2, steps_checked: 2 })?.finished, { to: "impl_review_waiting", text: "ステップが全部済みました" });
  assert.equal(finish("implementing", { steps_total: 2, steps_checked: 1 })?.finished, null);
  assert.deepEqual(finish("implementing"), { counts: [], finished: null }); // 数えるものがなければ済んでいない
  assert.deepEqual(finish("spec_review_fixing", { fix_selected_total: 2, fix_selected_done: 2 })?.finished, { to: "spec_review_fixed", text: "☑ の付いた指摘が全部済みました" });

  // 実装後レビュー修正中は、ステップと ☑ の両方が済んだときだけ（片方だけでは済んでいない）
  const fixing = { steps_total: 3, steps_checked: 3, fix_selected_total: 2, fix_selected_done: 2 };
  assert.deepEqual(finish("impl_review_fixing", fixing)?.finished, { to: "impl_review_fixed", text: "☑ の付いた指摘とステップが全部済みました" });
  assert.equal(finish("impl_review_fixing", { ...fixing, steps_checked: 2 })?.finished, null);
  assert.deepEqual(finish("impl_review_fixing", { ...fixing, fix_selected_done: 1 }), {
    counts: [
      { part: "fixes", name: "☑ の付いた指摘", done: 1, total: 2 },
      { part: "steps", name: "ステップ", done: 3, total: 3 },
    ],
    finished: null,
  });
  // 片方がなければ、もう片方だけで決める
  assert.equal(finish("impl_review_fixing", { steps_total: 3, steps_checked: 3 })?.finished?.text, "ステップが全部済みました");
  assert.equal(finish("impl_review_fixing", { fix_selected_total: 2, fix_selected_done: 2 })?.finished?.text, "☑ の付いた指摘が全部済みました");
});
