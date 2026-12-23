import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { TASK_PROMPT_KINDS } from "./prompts";
import {
  askMoveTo,
  canStopAfterSteps,
  fixButtonOf,
  isFixButton,
  isDocsPromptKind,
  promptKindUsageText,
  recordsImplWorkplace,
  startButtonOf,
  startButtonsOf,
  STEP_STOP_TEXT,
  withStepStop,
  type StartButton,
} from "./startButtons";

/** その状態のボタンを全部（見出しのボタンと直すボタン） */
const allOf = (s: TaskState): StartButton[] => {
  const fix = fixButtonOf(s);
  return fix === null ? [...startButtonsOf(s)] : [...startButtonsOf(s), fix];
};

const row = (b: { label: string; kind: string; moveTo: string | null }) => `${b.label}:${b.kind}→${b.moveTo ?? "移さない"}`;

test("状態ごとの見出しのボタン: 名前・送る文の頼み方・押したときに移す先（仕様レビュー修正済みは 3 つ・実装待ちは 2 つ。ステップ作成・確認・完了・取消には出さない）", () => {
  const table = Object.fromEntries(TASK_STATES.map((s) => [s, startButtonsOf(s).map(row)]));
  assert.deepEqual(table, {
    spec_writing: ["仕様レビュー開始:spec_review→spec_reviewing"],
    spec_reviewing: ["続ける:spec_review→移さない"],
    spec_review_checking: [],
    spec_review_fixing: ["続ける:spec_fix→移さない"],
    spec_review_fixed: ["再レビュー:spec_review→spec_reviewing", "設計を頼む:design→design_writing", "実行する:execute→impl_step_writing"],
    design_writing: ["続ける:design→移さない"],
    design_checking: ["実行する:execute→impl_step_writing"],
    impl_waiting: ["設計を頼む:design→design_writing", "実行する:execute→impl_step_writing"],
    impl_step_writing: [],
    implementing: ["続ける:continue→移さない"],
    impl_review_waiting: ["実装後レビューを頼む:review→impl_reviewing"],
    impl_reviewing: ["続ける:review→移さない"],
    impl_review_checking: [],
    impl_review_fix_step_writing: [],
    impl_review_fixing: ["続ける:continue→移さない"],
    impl_review_fixed: ["実装後レビューを頼む:review→impl_reviewing"],
    done_checking: [],
    done: [],
    cancelled: [],
  });
  // ［続ける］は AI が作業する状態だけに出る（移す先のあるボタンは、人の番の状態から AI の番へ移す）
  for (const s of TASK_STATES) {
    for (const b of startButtonsOf(s)) assert.equal(b.moveTo === null, isAiTurnState(s), `${s}:${b.label}`);
  }
});

test("直すボタンは確認の状態だけ: 仕様レビュー確認は［仕様修正開始］で仕様レビュー修正中へ、実装後レビュー確認は［実装後レビュー指摘を直す］で修正ステップ作成へ", () => {
  const fixes = TASK_STATES.flatMap((s) => {
    const b = fixButtonOf(s);
    return b === null ? [] : [`${s}=${row(b)}`];
  });
  assert.deepEqual(fixes, [
    "spec_review_checking=仕様修正開始:spec_fix→spec_review_fixing",
    "impl_review_checking=実装後レビュー指摘を直す:review_fix→impl_review_fix_step_writing",
  ]);
  assert.equal(isFixButton("spec_review_checking", "spec_fix"), true);
  assert.equal(isFixButton("impl_review_checking", "spec_fix"), false);
  assert.equal(isFixButton("spec_review_fixing", "spec_fix"), false);
});

test("押したボタンは状態と頼み方で 1 つに決まる（同じ状態に同じ頼み方のボタンは 2 つない）。ない組み合わせは null", () => {
  for (const s of TASK_STATES) {
    const kinds = allOf(s).map((b) => b.kind);
    assert.equal(new Set(kinds).size, kinds.length, s);
  }
  assert.equal(startButtonOf("spec_review_fixed", "spec_review")?.label, "再レビュー");
  assert.equal(startButtonOf("spec_review_fixed", "execute")?.moveTo, "impl_step_writing");
  assert.equal(startButtonOf("impl_review_checking", "review_fix")?.moveTo, "impl_review_fix_step_writing");
  assert.equal(startButtonOf("impl_review_fixing", "review_fix"), null);
  assert.equal(startButtonOf("design_checking", "design"), null);
  assert.equal(startButtonOf("impl_waiting", "review"), null);
  assert.equal(startButtonOf("done", "continue"), null);
});

test("ポップオーバーの見出しはボタンごと", () => {
  const titles = TASK_STATES.flatMap((s) => allOf(s).map((b) => `${s}:${b.title}`));
  assert.deepEqual(titles, [
    "spec_writing:仕様レビューを始める",
    "spec_reviewing:仕様レビューを続ける",
    "spec_review_checking:仕様の修正を始める",
    "spec_review_fixing:仕様の修正を続ける",
    "spec_review_fixed:仕様を再レビューする",
    "spec_review_fixed:設計を頼む",
    "spec_review_fixed:タスクを実行する",
    "design_writing:設計を続ける",
    "design_checking:タスクを実行する",
    "impl_waiting:設計を頼む",
    "impl_waiting:タスクを実行する",
    "implementing:実装を続ける",
    "impl_review_waiting:実装後レビューを頼む",
    "impl_reviewing:実装後レビューを続ける",
    "impl_review_checking:実装後レビュー指摘を直す",
    "impl_review_fixing:実装後レビュー指摘の修正を続ける",
    "impl_review_fixed:実装後レビューを頼む",
  ]);
});

test("「ステップを書いたら止まる」は、移す先がステップ作成のボタンだけ。オンなら頼む文の最後に止まる文を 1 つ足す", () => {
  const stops = TASK_STATES.flatMap((s) => allOf(s).flatMap((b) => (canStopAfterSteps(b) ? [`${s}:${b.label}`] : [])));
  assert.deepEqual(stops, ["spec_review_fixed:実行する", "design_checking:実行する", "impl_waiting:実行する", "impl_review_checking:実装後レビュー指摘を直す"]);
  assert.equal(withStepStop("実行してください。\n", true), `実行してください。\n\n${STEP_STOP_TEXT}`);
  assert.equal(withStepStop("実行してください。\n", false), "実行してください。\n");
});

test("文書だけを読み書きする頼み方（仕様側と設計）と、頼んだチャットの作業場所を実装の作業場所に記録する頼み方", () => {
  assert.deepEqual(TASK_PROMPT_KINDS.filter(isDocsPromptKind), ["spec_review", "spec_fix", "design"]);
  assert.deepEqual(TASK_PROMPT_KINDS.filter(recordsImplWorkplace), ["execute", "continue", "review_fix"]);
});

test("頼み方を送るボタンの説明: どの状態のどのボタンで送るかと移す先を、ボタンの表から作る（直すボタンは ☑ を付けた指摘の）", () => {
  assert.deepEqual(
    TASK_PROMPT_KINDS.map((kind) => promptKindUsageText(kind)),
    [
      "仕様作成のタスクの［仕様レビュー開始］・仕様レビュー修正済みのタスクの［再レビュー］と、仕様レビュー中のタスクの［続ける］で送る文です（押すとタスクは仕様レビュー中に移ります）。",
      "仕様レビュー確認で ☑ を付けた指摘の［仕様修正開始］と、仕様レビュー修正中のタスクの［続ける］で送る文です（押すとタスクは仕様レビュー修正中に移ります）。",
      "仕様レビュー修正済み・実装待ちのタスクの［設計を頼む］と、設計中のタスクの［続ける］で送る文です（押すとタスクは設計中に移ります）。",
      "仕様レビュー修正済み・設計確認・実装待ちのタスクの［実行する］で送る文です（押すとタスクは実装ステップ作成に移ります）。",
      "実装中・実装後レビュー修正中のタスクの［続ける］で送る文です。",
      "実装後レビュー待ち・実装後レビュー修正済みのタスクの［実装後レビューを頼む］と、実装後レビュー中のタスクの［続ける］で送る文です（押すとタスクは実装後レビュー中に移ります）。",
      "実装後レビュー確認で ☑ を付けた指摘の［実装後レビュー指摘を直す］で送る文です（押すとタスクは実装後レビュー修正ステップ作成に移ります）。",
    ],
  );
});

test("askMoveTo: その状態の、その頼み方のボタンで移す先（AI への文で使う）。移すボタンがなければ投げる", () => {
  assert.equal(askMoveTo("impl_waiting", "execute"), "impl_step_writing");
  assert.equal(askMoveTo("impl_review_checking", "review_fix"), "impl_review_fix_step_writing");
  assert.throws(() => askMoveTo("implementing", "continue"), /移すボタンがありません/);
  assert.throws(() => askMoveTo("done", "execute"), /移すボタンがありません/);
});
