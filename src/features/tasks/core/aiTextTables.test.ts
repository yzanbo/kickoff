// AI への文（状態ごとの案内・移したあとの案内・ツールの使い方と説明）の状態の名前と id・移す先が、表（TASK_STATE_LABELS・nextStateOf・
// ボタンの移す先）と合うか。手で書いた文が、状態を足す・名前を変える・流れを変えたときに古いまま残るのを見つける
import assert from "node:assert/strict";
import { test } from "vitest";
import { z } from "zod";
import { TASK_STATE_LABELS, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { nextStateOf, taskStateRef } from "@shared/tasks/flow";
import { DESIGN_FINISHED_CHECK, DESIGN_RULES, FIX_WITH_DESIGN, FOLLOW_DESIGN, IMPL_REVIEW_FOCUS, REVIEW_WITH_DESIGN, WAITS_ASK_EXCEPTION, WAITS_WHEN } from "@shared/tasks/promptRules";
import { fixButtonOf, startButtonsOf } from "@shared/tasks/startButtons";
import { makeTaskSummary, makeTaskWait, stateTextMismatches } from "@shared/tasks/testing";
import { isBeforeImpl } from "@shared/tasks/waits";
import type { AiTurn } from "@/foundation/core/aiTools/tool";
import type { TaskToolDeps } from "./aiTaskBase";
import { nextStepHint, USAGE_LINES } from "./aiStateText";
import { afterMoveHint } from "./aiTaskState";
import { taskToolGroup } from "./tools";

/** 呼ばない偽物（ツールの組を作るだけで、ツールは呼ばない） */
const unused = (name: string): object =>
  new Proxy(
    {},
    {
      get: (_target, key) => () => {
        throw new Error(`${name}.${String(key)} は呼ばない`);
      },
    },
  );

/** 引数の説明（.describe で書いたもの。zod 4 は全体の登録先に置く） */
const descriptionOf = (schema: z.core.$ZodType): string => z.globalRegistry.get(schema)?.description ?? "";

/** 状態ごとの案内（作業の途中で確認に未対応がある形と、何もない形） */
const hintsOf = (state: TaskState): string[] => [
  nextStepHint(makeTaskSummary(1, { state, steps_total: 2, steps_checked: 1, fix_selected_total: 2, fix_selected_done: 1, fix_scope_open_count: 1 })),
  nextStepHint(makeTaskSummary(1, { state })),
];

test("状態ごとの案内と移したあとの案内: 状態の名前と id が表と合い、作業を終えたら次の状態へ、チャットで頼まれたらボタンと同じ先へ移すよう書く", () => {
  for (const state of TASK_STATES) {
    for (const text of [...hintsOf(state), afterMoveHint(state)]) assert.deepEqual(stateTextMismatches(text), [], `${state}: ${text}`);
    const [working] = hintsOf(state);
    const next = nextStateOf(state);
    if (next !== null) assert.ok(working.includes(taskStateRef(next)), `${state} の案内に次の状態がない: ${working}`);
    const fix = fixButtonOf(state);
    for (const b of [...startButtonsOf(state), ...(fix === null ? [] : [fix])]) {
      if (b.moveTo !== null) assert.ok(working.includes(taskStateRef(b.moveTo)), `${state} の案内に［${b.label}］の移す先がない: ${working}`);
    }
  }
});

test("決まりの文（promptRules.ts）は、チャットで頼まれたときにも届くよう、その作業の状態の案内と移したあとの案内の両方だけに入る", () => {
  const rules: [string, TaskState[]][] = [
    [IMPL_REVIEW_FOCUS, ["impl_reviewing"]],
    [FOLLOW_DESIGN, ["impl_step_writing", "implementing", "impl_review_fix_step_writing", "impl_review_fixing"]],
    [DESIGN_FINISHED_CHECK, ["impl_step_writing"]],
    [REVIEW_WITH_DESIGN, ["spec_reviewing"]],
    [FIX_WITH_DESIGN, ["spec_review_fixing"]],
    [DESIGN_RULES, ["design_writing"]],
  ];
  for (const [rule, states] of rules) {
    assert.deepEqual(TASK_STATES.filter((state) => hintsOf(state)[0]!.includes(rule)), states, rule);
    assert.deepEqual(TASK_STATES.filter((state) => afterMoveHint(state).includes(rule)), states, rule);
  }
  // 仕様を「フォルダの .md」とは呼ばない（仕様書が HTML のタスクがあるため）
  for (const state of TASK_STATES) for (const text of [...hintsOf(state), afterMoveHint(state)]) assert.doesNotMatch(text, / \.md/, state);
});

test("始める前に 1 回聞く案内は、実装の前で、済んでいない完了待ちがあるときだけ、状態の案内に出る（移したあとの返事には出さない）", () => {
  const asks = (state: TaskState, waits = [makeTaskWait(126)]) => nextStepHint(makeTaskSummary(1, { state, waits })).includes("チャットで 1 回だけ「");
  assert.deepEqual(TASK_STATES.filter((state) => asks(state)), TASK_STATES.filter(isBeforeImpl));
  assert.equal(asks("impl_waiting", []), false);
  assert.equal(asks("impl_waiting", [makeTaskWait(126, { state: "done" })]), false);
  for (const state of TASK_STATES) assert.doesNotMatch(afterMoveHint(state), /1 回だけ「/, state);
});

test("ツールの使い方と説明: 状態の名前と id・「A → B」が表と合い、次へ移す組を全部並べる", () => {
  const deps = new Proxy({ store: { projects: { get: () => undefined } } } as Record<string, unknown>, { get: (target, key) => (typeof key === "string" && key in target ? target[key] : unused(String(key))) });
  const group = taskToolGroup(deps as unknown as TaskToolDeps);
  const turn = { chatId: 1, projectId: 1, provider: "claude", workdir: "/", signal: new AbortController().signal, perTurn: <T>(_key: string, init: () => T) => init() } as unknown as AiTurn;
  const instructions = typeof group.instructions === "function" ? group.instructions(turn) : group.instructions;
  const tools = group.open(turn) ?? [];
  const texts = [...instructions, ...USAGE_LINES, ...tools.flatMap((t) => [t.description, ...Object.values(t.input).map((s) => descriptionOf(s))])];
  for (const text of texts) assert.deepEqual(stateTextMismatches(text), [], text);
  const all = instructions.join("\n");
  for (const state of TASK_STATES) {
    const next = nextStateOf(state);
    if (next !== null) assert.ok(all.includes(`${TASK_STATE_LABELS[state]} → ${TASK_STATE_LABELS[next]}`), `${state} の次へ移す組がない`);
  }
  // 設計は、設計のない状態からでもチャットで頼める（仕様・設計・実装待ちの案内にも、移す先を書く）
  const design = taskStateRef("design_writing");
  assert.match(all, /「設計して」「設計を直して」「設計を戻して」は、どの状態からでも設計中/);
  // 短い「直して」「戻して」は、大グループが設計なら設計中へ
  assert.match(all, /「直して」は大グループが仕様なら仕様レビュー修正中・設計なら設計中・ほかは実装後レビュー修正ステップ作成、「戻して」は大グループが設計なら設計中/);
  for (const state of ["spec_writing", "spec_review_checking", "spec_review_fixed", "design_checking", "impl_waiting"] as const) assert.ok(hintsOf(state).every((text) => text.includes(design)), state);
  // 「聞かずに移す」と書いた 4 か所（頼まれ方・状態・使い方の行・edit_task の state）に例外を添え、いつ付けるかも伝える
  assert.equal(texts.filter((text) => text.includes(WAITS_ASK_EXCEPTION)).length, 4);
  assert.ok(all.includes(WAITS_WHEN) && USAGE_LINES.some((line) => line.includes(WAITS_WHEN)));
  // edit_task の state の説明は、全部の状態の id と名前
  const edit = tools.find((t) => t.name === "edit_task");
  const state = edit?.input.state;
  const described = state === undefined ? "" : descriptionOf(state);
  for (const state of TASK_STATES) assert.ok(described.includes(`${state} = ${TASK_STATE_LABELS[state]}`), state);
});
