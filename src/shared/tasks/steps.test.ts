import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { makeTaskStep, makeTaskStepList } from "./testing";
import {
  countSteps,
  currentStepList,
  isStepWritingState,
  progressCountsList,
  progressKindOf,
  progressNameOf,
  progressRatioOf,
  stepListName,
  stepListSummary,
  stepListTitle,
  stepsOfList,
  workListOf,
} from "./steps";

const checked = "2026-12-01T00:00:00Z";
const steps = [
  makeTaskStep(1, "実装 1 の行", { list_id: 1, checked_at: checked, checked_by: "ai" }),
  makeTaskStep(3, "修正 1 の行 a", { list_id: 2, checked_at: checked, checked_by: "user" }),
  makeTaskStep(4, "修正 1 の行 b", { list_id: 2, is_goal: true }),
];

test("進みに数えるもの: レビュー中は観点・仕様レビュー修正中は直す指摘・ステップを使う状態と人の番の実装後レビュー・完了・取消はいまのリスト。仕様の検討・設計・実装待ちは出さない", () => {
  assert.deepEqual(
    TASK_STATES.map((state) => [state, progressKindOf(state)]),
    [
      ["spec_writing", null],
      ["spec_reviewing", "viewpoints"],
      ["spec_review_checking", null],
      ["spec_review_fixing", "fix_targets"],
      ["spec_review_fixed", null],
      ["design_writing", null],
      ["design_checking", null],
      ["impl_waiting", null],
      ["impl_step_writing", "list"],
      ["implementing", "list"],
      ["impl_review_waiting", "list"],
      ["impl_reviewing", "viewpoints"],
      ["impl_review_checking", "list"],
      ["impl_review_fix_step_writing", "list"],
      ["impl_review_fixing", "list"],
      ["impl_review_fixed", "list"],
      ["done_checking", "list"],
      ["done", "list"],
      ["cancelled", "list"],
    ],
  );
});

test("進みのバー: レビュー中・仕様レビュー修正中・実装中・実装後レビュー修正中で数えるものがあるときだけ、チェックした数の割合（ステップ作成・待ち・確認・完了は出さない）", () => {
  assert.deepEqual(
    TASK_STATES.filter((state) => progressRatioOf(state, 1, 2) !== null),
    ["spec_reviewing", "spec_review_fixing", "implementing", "impl_reviewing", "impl_review_fixing"],
  );
  assert.equal(progressRatioOf("implementing", 5, 12), 5 / 12);
  assert.equal(progressRatioOf("impl_reviewing", 3, 3), 1);
  assert.equal(progressRatioOf("spec_review_fixing", 1, 4), 1 / 4);
  assert.equal(progressRatioOf("implementing", 0, 0), null);
});

test("進みに数えているものの名前: リストは種類と番号（分からなければ「ステップ」）・観点はレビューの側・直す指摘。出さない状態は null", () => {
  assert.equal(progressNameOf("implementing", { kind: "impl", number: 2 }), "実装 2 のステップ");
  assert.equal(progressNameOf("impl_review_checking", { kind: "fix", number: 1 }), "修正 1 のステップ");
  assert.equal(progressNameOf("done", null), "ステップ");
  assert.equal(progressNameOf("spec_reviewing", null), "仕様レビューの観点");
  assert.equal(progressNameOf("impl_reviewing", { kind: "impl", number: 1 }), "実装後レビューの観点");
  assert.equal(progressNameOf("spec_review_fixing", null), "直す指摘");
  assert.equal(progressNameOf("impl_waiting", { kind: "impl", number: 1 }), null);
});

test("いまのリストを進みに数えるか: 実装の作業（ステップ作成・実装中）は実装 N だけ・修正の作業は修正 N だけ。人の番はどちらでも数える", () => {
  assert.deepEqual(
    TASK_STATES.filter((state) => progressKindOf(state) === "list").map((state) => [state, progressCountsList(state, "impl"), progressCountsList(state, "fix")]),
    [
      ["impl_step_writing", true, false],
      ["implementing", true, false],
      ["impl_review_waiting", true, true],
      ["impl_review_checking", true, true],
      ["impl_review_fix_step_writing", false, true],
      ["impl_review_fixing", false, true],
      ["impl_review_fixed", true, true],
      ["done_checking", true, true],
      ["done", true, true],
      ["cancelled", true, true],
    ],
  );
});

test("ステップ作成の状態: 実装ステップ作成と実装後レビュー修正ステップ作成だけ", () => {
  assert.deepEqual(
    TASK_STATES.filter((state) => isStepWritingState(state)),
    ["impl_step_writing", "impl_review_fix_step_writing"],
  );
});

test("作業のリスト: 実装・修正のステップ作成と作業中だけが持ち、種類と役目（ステップ作成・作業中）を決める。仕様の側と人の番は持たない", () => {
  assert.deepEqual(
    TASK_STATES.flatMap((state) => {
      const work = workListOf(state);
      return work === null ? [] : [`${state}:${work.kind}:${work.stage}`];
    }),
    ["impl_step_writing:impl:writing", "implementing:impl:working", "impl_review_fix_step_writing:fix:writing", "impl_review_fixing:fix:working"],
  );
});

test("リストの名前: 種類と番号。修正のリストは直す指摘の数を添える（数えていなければ添えない）", () => {
  assert.equal(stepListName(makeTaskStepList(1, { number: 2 })), "実装 2");
  assert.equal(stepListTitle(makeTaskStepList(1, { number: 2 })), "実装 2");
  assert.equal(stepListTitle(makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 3 })), "修正 1（指摘 3 件）");
  assert.equal(stepListTitle(makeTaskStepList(2, { kind: "fix", number: 1 })), "修正 1");
});

test("いまのリストは、種類によらず、最後に使い始めたもの（used_at）。同じ時刻なら後に作ったもの（リストがなければ null）", () => {
  const at = (day: number) => `2026-12-0${day}T00:00:00.000Z`;
  const impl1 = makeTaskStepList(1, { created_at: at(1), used_at: at(1) });
  const fix1 = makeTaskStepList(2, { kind: "fix", number: 1, created_at: at(2), used_at: at(2) });
  assert.equal(currentStepList([impl1, fix1])?.id, 2);
  // 修正のあとに実装 1 の続きを始めると、後に作った修正 1 より実装 1 がいまのリスト
  assert.equal(currentStepList([{ ...impl1, used_at: at(3) }, fix1])?.id, 1);
  // 同じ時刻なら後に作ったもの（並びの順によらない）
  assert.equal(currentStepList([makeTaskStepList(3, { kind: "fix", number: 1 }), makeTaskStepList(1), makeTaskStepList(2, { number: 2 })])?.id, 3);
  assert.equal(currentStepList([]), null);
});

test("リストの行: 渡した並びのまま分ける", () => {
  assert.deepEqual(stepsOfList(steps, 2).map((s) => s.id), [3, 4]);
  assert.deepEqual(stepsOfList(steps, 9), []);
  assert.deepEqual(countSteps(stepsOfList(steps, 2)), { checked: 1, total: 2 });
});

test("リストの要約: 名前と「チェックした数/全部」。修正のリストは指摘の数も", () => {
  assert.equal(stepListSummary(makeTaskStepList(1), stepsOfList(steps, 1)), "実装 1（1/1）");
  assert.equal(stepListSummary(makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 2 }), stepsOfList(steps, 2)), "修正 1（指摘 2 件・1/2）");
  assert.equal(stepListSummary(makeTaskStepList(3, { number: 2 }), []), "実装 2（0/0）");
});
