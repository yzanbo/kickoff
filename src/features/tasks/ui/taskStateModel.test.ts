import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import { allStepsChecked, doneConfirmOf, firstLine, stateActionsOf } from "./taskStateModel";

const actions = (patch: Parameters<typeof makeTaskSummary>[1]) => stateActionsOf(makeTaskSummary(1, patch)).map((a) => [a.kind, a.to, a.label, a.disabled]);

test("状態を移す操作: 人が移せる先だけを流れの順に並べ、取消を最後に置く", () => {
  assert.deepEqual(actions({ state: "considering", steps_total: 2 }), [
    ["confirm", "ready", "タスク化する", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  assert.deepEqual(actions({ state: "ready" }), [
    ["start", "running", "実行中にする", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  assert.deepEqual(actions({ state: "running" }), [
    ["done", "done", "済にする…", null],
    ["cancel", "cancelled", "取消にする…", null],
  ]);
  // 済・取消は戻すだけ（済からは実行中・取消からは検討中）
  assert.deepEqual(actions({ state: "done" }), [["restore", "running", "実行中に戻す", null]]);
  assert.deepEqual(actions({ state: "cancelled" }), [["restore", "considering", "検討中に戻す", null]]);
});

test("状態を移す操作: ステップがなければタスク化は押せず、理由を添える", () => {
  const [confirm] = stateActionsOf(makeTaskSummary(1, { state: "considering", steps_total: 0 }));
  assert.equal(confirm?.kind, "confirm");
  assert.equal(confirm?.disabled, "ステップを 1 つ以上書くとタスク化できます");
});

test("済にする確かめ: チェックのないステップが残っていれば数を添える", () => {
  assert.deepEqual(doneConfirmOf(makeTaskSummary(63, { name: "一覧", steps_total: 5, steps_checked: 3 })), {
    title: "「0063 一覧」を済にしますか？",
    message: "チェックのないステップが 2 個あります。",
  });
  assert.equal(doneConfirmOf(makeTaskSummary(63, { steps_total: 2, steps_checked: 2 })).message, undefined);
});

test("済にしますか？の知らせ: 実行中で、ステップが全部チェック済みのときだけ", () => {
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 2, steps_checked: 2 })), true);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 2, steps_checked: 1 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "running", steps_total: 0, steps_checked: 0 })), false);
  assert.equal(allStepsChecked(makeTaskSummary(1, { state: "ready", steps_total: 1, steps_checked: 1 })), false);
});

test("理由の 1 行目: 空の行を飛ばし、書かれていなければ null", () => {
  assert.equal(firstLine("\n  要らなくなった  \n詳しく"), "要らなくなった");
  assert.equal(firstLine(null), null);
  assert.equal(firstLine("\n \n"), null);
});
