import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES } from "@shared/chat/chatTask";
import { TASK_EDIT_KINDS } from "@shared/tasks/tools";
import { claimsByMove, editWriteOf, isWorkWrite, requestAfter, workerOnMove, workerOnWorkWrite, type AiTaskWrite, type WorkerChange } from "./workerModel";

const set = (chatId: number): WorkerChange => ({ kind: "set", chatId });
const KEEP: WorkerChange = { kind: "keep" };
const CLEAR: WorkerChange = { kind: "clear" };

test("作業を頼まれたチャット: 青でない状態へ移ったら、だれが移しても空にする", () => {
  for (const to of TASK_STATES.filter((s) => !isAiTurnState(s))) {
    assert.deepEqual(workerOnMove("implementing", to, { actor: "user", via: "start", chatId: 3 }), CLEAR, to);
    assert.deepEqual(workerOnMove("implementing", to, { actor: "ai", chatId: 3, underWorker: true }), CLEAR, to);
  }
});

test("作業を頼まれたチャット: 人が頼むボタンで頼んだらそのチャットにし、元に戻すボタンで青へ戻したら空にし、ほかの道は替えない", () => {
  assert.deepEqual(workerOnMove("impl_waiting", "impl_step_writing", { actor: "user", via: "start", chatId: 5 }), set(5));
  // ［続ける］（移さずに頼む）も頼んだチャットにする
  assert.deepEqual(workerOnMove("implementing", "implementing", { actor: "user", via: "start", chatId: 6 }), set(6));
  assert.deepEqual(workerOnMove("impl_review_checking", "impl_reviewing", { actor: "user", via: "undo", chatId: null }), CLEAR);
  assert.deepEqual(workerOnMove("impl_review_fixed", "impl_reviewing", { actor: "user", via: "notice", chatId: null }), KEEP);
  assert.deepEqual(workerOnMove("impl_waiting", "impl_step_writing", { actor: "user", via: undefined, chatId: null }), KEEP);
});

test("作業を頼まれたチャット: AI が青でない状態から青へ移したらその AI、青のあいだの頼まれたチャットと子孫の移しは替えず、その外の移しは入れ替える", () => {
  assert.deepEqual(workerOnMove("impl_waiting", "impl_step_writing", { actor: "ai", chatId: 8, underWorker: false }), set(8));
  // 頼まれたチャットの子孫の AI でも、青でない状態からの移しは、その AI のチャットにする（前の作業のチャットの子でも、新しい作業として頼まれたチャットになる）
  assert.deepEqual(workerOnMove("impl_waiting", "impl_step_writing", { actor: "ai", chatId: 8, underWorker: true }), set(8));
  assert.deepEqual(workerOnMove("impl_step_writing", "implementing", { actor: "ai", chatId: 9, underWorker: true }), KEEP);
  assert.deepEqual(workerOnMove("impl_step_writing", "implementing", { actor: "ai", chatId: 9, underWorker: false }), set(9));
  // レビューを中断してから青へ移すときは、中断する前の状態（レビュー中）から 1 回の移しとして見る
  assert.deepEqual(workerOnMove("impl_reviewing", "impl_review_fix_step_writing", { actor: "ai", chatId: 9, underWorker: true }), KEEP);
});

test("作業の書き込みをした AI: 空ならその AI、頼まれたチャットか子孫なら替えず、その外はロックが外れているときだけ入れ替える", () => {
  assert.deepEqual(workerOnWorkWrite(null, 4, false, false), set(4));
  assert.deepEqual(workerOnWorkWrite(2, 4, true, false), KEEP);
  assert.deepEqual(workerOnWorkWrite(2, 4, false, true), KEEP);
  assert.deepEqual(workerOnWorkWrite(2, 4, false, false), set(4));
});

test("作業の書き込み: 青の状態ごとに、その作業に当たる書き込みだけ（青でない状態にはない）", () => {
  const writes: AiTaskWrite[] = [...TASK_EDIT_KINDS, "check_step", "check_viewpoint", "fix_finding", "reopen_finding"];
  const table = Object.fromEntries(TASK_STATES.map((s) => [s, writes.filter((w) => isWorkWrite(s, w))]));
  const steps = ["add_step", "edit_step", "remove_step", "set_goal"];
  const fix = ["check_step", "fix_finding"];
  const review = ["write_viewpoints", "add_viewpoint", "edit_viewpoint", "remove_viewpoint", "add_finding", "new_review", "check_viewpoint", "reopen_finding"];
  const sorted = (xs: string[]) => [...xs].sort();
  assert.deepEqual(
    Object.fromEntries(Object.entries(table).map(([s, ws]) => [s, sorted(ws)])),
    Object.fromEntries(
      TASK_STATES.map((s) => {
        if (s === "impl_step_writing" || s === "impl_review_fix_step_writing") return [s, sorted(steps)];
        if (s === "implementing" || s === "spec_review_fixing" || s === "impl_review_fixing") return [s, sorted(fix)];
        if (s === "spec_reviewing" || s === "impl_reviewing") return [s, sorted(review)];
        return [s, []];
      }),
    ),
  );
});

test("AI の番（青）の状態は、作業の書き込みがあるか、同じ状態の指定で作業を頼まれたチャットを決めるか（claimsByMove。設計中）のどちらか片方。ほかの状態はどちらでもない", () => {
  const writes: AiTaskWrite[] = [...TASK_EDIT_KINDS, "check_step", "check_viewpoint", "fix_finding", "reopen_finding"];
  for (const s of TASK_STATES) assert.equal(Number(writes.some((w) => isWorkWrite(s, w))) + Number(claimsByMove(s)), isAiTurnState(s) ? 1 : 0, s);
  assert.deepEqual(TASK_STATES.filter(claimsByMove), ["design_writing"]);
});

test("指摘の更新は、修正済みにする・未対応に戻す（再指摘）を分け、ほかの行き先は update_finding のまま（作業の書き込みにしない）", () => {
  assert.equal(editWriteOf("update_finding", "fixed"), "fix_finding");
  assert.equal(editWriteOf("update_finding", "open"), "reopen_finding");
  assert.equal(editWriteOf("update_finding", undefined), "update_finding");
  assert.equal(editWriteOf("add_step", "fixed"), "add_step");
  assert.equal(isWorkWrite("implementing", editWriteOf("update_finding", "open")), false);
  assert.equal(isWorkWrite("impl_reviewing", editWriteOf("update_finding", "fixed")), false);
});

test("いまの依頼の番号: 頼むボタンはその番号にし、人のほかの移しは消し、AI は作業を頼まれたチャットが替わったときだけ消す", () => {
  // 頼むボタン: 前の番号・チャットによらず、頼んだ依頼の番号（同じチャットに頼み直しても新しい番号）
  assert.equal(requestAfter(3, 5, 5, { kind: "button", request: 4 }), 4);
  assert.equal(requestAfter(null, null, 7, { kind: "button", request: 1 }), 1);
  // 人のメニュー・ドラッグ・知らせのボタン・元に戻す・確かめ: 作業を頼まれたチャットを替えなくても消す
  assert.equal(requestAfter(3, 5, 5, { kind: "user" }), null);
  // AI: 頼まれたチャットか子孫の移し・書き込み（替えない）は残し、入れ替わった・空になったら消す
  assert.equal(requestAfter(3, 5, 5, { kind: "ai" }), 3);
  assert.equal(requestAfter(3, 5, 8, { kind: "ai" }), null);
  assert.equal(requestAfter(3, 5, null, { kind: "ai" }), null);
  assert.equal(requestAfter(null, null, 8, { kind: "ai" }), null);
});
