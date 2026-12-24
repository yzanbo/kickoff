import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { nextStateOf, taskStateRef } from "./flow";
import {
  DEFAULT_TASK_PROMPTS,
  isTaskPromptKind,
  renderTaskPrompt,
  stalePromptWordsOf,
  TASK_PROMPT_KIND_LABELS,
  TASK_PROMPT_KINDS,
  TASK_PROMPT_PLACEHOLDERS,
  taskPromptsOf,
} from "./prompts";
import { DESIGN_FINISHED_CHECK, DESIGN_RULES, FIX_WITH_DESIGN, FOLLOW_DESIGN, IMPL_REVIEW_FOCUS, REVIEW_WITH_DESIGN } from "./promptRules";
import { fixButtonOf, startButtonsOf } from "./startButtons";
import { isStepWritingState } from "./steps";
import { stateTextMismatches } from "./testing";

test("頼み方の種類は 7 つ（調べるはない）。名前は ⚙ の欄とボタンの名前", () => {
  assert.deepEqual(
    TASK_PROMPT_KINDS.map((k) => TASK_PROMPT_KIND_LABELS[k]),
    ["仕様レビュー開始", "仕様修正開始", "設計を頼む", "実行する", "続ける", "実装後レビューを頼む", "実装後レビュー指摘を直す"],
  );
  assert.equal(isTaskPromptKind("spec_review"), true);
  assert.equal(isTaskPromptKind("research"), false);
  assert.equal(isTaskPromptKind("done"), false);
});

test("差し込みは番号（4 桁）・名前・フォルダの場所に入れ替え、同じ差し込みが何度あってもすべて入れ替える。知らない {…} はそのまま", () => {
  const task = { number: 63, name: "ツールパネルでタスクを管理する", folder: "0063_ツールパネルでタスクを管理する" };
  assert.equal(
    renderTaskPrompt("{番号} {名前}（{フォルダ}）{番号} {日付} {名前", task),
    "0063 ツールパネルでタスクを管理する（_tasks/0063_ツールパネルでタスクを管理する）0063 {日付} {名前",
  );
  // 名前の $ は置き換えの記号として読まない・5 桁はそのまま
  assert.equal(renderTaskPrompt("{名前}/{番号}", { number: 10000, name: "$& と $1", folder: "10000_x" }), "$& と $1/10000");
});

test("⚙ の欄に並べる差し込みの説明は、どれも送るときに入れ替わる", () => {
  const task = { number: 1, name: "名前", folder: "0001_名前" };
  for (const { key } of TASK_PROMPT_PLACEHOLDERS) assert.ok(!renderTaskPrompt(`a${key}b`, task).includes(key), key);
});

test("既定の文はどれもタスクの場所を示して差し込みを使い、入れ替えると {…} が残らない。途中まで済んでいれば続きからと書く", () => {
  for (const kind of TASK_PROMPT_KINDS) {
    const text = renderTaskPrompt(DEFAULT_TASK_PROMPTS[kind], { number: 7, name: "名前", folder: "0007_名前" });
    assert.match(text, /^ノートフォルダの「_tasks\/0007_名前」にあるタスク 0007「名前」/, kind);
    assert.ok(!/[{}]/.test(text), kind);
    assert.ok(text.includes("途中まで済んでいれば"), kind);
  }
});

test("既定の文は、ボタンで移した先（［続ける］ならその状態）の次の状態を名前と id で書き、ステップ作成なら、その次の作業中の次も書く。状態の書き方は表と合う", () => {
  for (const kind of TASK_PROMPT_KINDS) assert.deepEqual(stateTextMismatches(DEFAULT_TASK_PROMPTS[kind]), [], kind);
  for (const state of TASK_STATES) {
    const fix = fixButtonOf(state);
    for (const b of [...startButtonsOf(state), ...(fix === null ? [] : [fix])]) {
      const text = DEFAULT_TASK_PROMPTS[b.kind];
      const work = b.moveTo ?? state;
      const next = nextStateOf(work);
      assert.ok(next !== null, `${state} の［${b.label}］で作業する状態に次がない`);
      assert.ok(text.includes(taskStateRef(next)), `${state} の［${b.label}］の文に ${next} がない`);
      if (!isStepWritingState(work)) continue;
      const after = nextStateOf(next);
      assert.ok(after !== null && text.includes(taskStateRef(after)), `${state} の［${b.label}］の文に作業中の次がない`);
    }
  }
});

test("表と照らす決まり（stateTextMismatches）: 名前と id が違う・古い状態の id・次の状態でない「A → B」を見つけ、流れの並びとほかの id は見ない", () => {
  assert.deepEqual(
    stateTextMismatches("実装中（implementing）・実装中（impl_reviewing）・実行中（running）・implementing = 実装後").map((m) => m.split(":")[0]),
    ["名前が合わない", "古い状態の id", "名前が合わない"],
  );
  assert.deepEqual(stateTextMismatches("実装中 → 実装後レビュー待ち・実装中 → 完了・仕様作成 → 仕様レビュー中 → 仕様レビュー確認"), ["次の状態と合わない: 実装中 → 完了"]);
  assert.deepEqual(stateTextMismatches("update_finding（fixed）・part でコード（code）・code = コード"), []);
});

test("実装後レビュー修正中で終える頼み方（続ける・実装後レビュー指摘を直す）は、ステップと ☑ の付いた指摘の両方が済んだら次へ移すと書く（作業が全部済んだかの決まりと同じ）", () => {
  for (const kind of ["continue", "review_fix"] as const) assert.ok(DEFAULT_TASK_PROMPTS[kind].includes(`ステップと ☑ の付いた指摘が全部済んだら`), kind);
});

test("決まりの文（promptRules.ts）は、その作業の頼み方だけに入る", () => {
  const kindsWith = (rule: string) => TASK_PROMPT_KINDS.filter((kind) => DEFAULT_TASK_PROMPTS[kind].includes(rule));
  assert.deepEqual(kindsWith(IMPL_REVIEW_FOCUS), ["review"]);
  assert.deepEqual(kindsWith(FOLLOW_DESIGN), ["execute", "continue", "review_fix"]);
  assert.deepEqual(kindsWith(DESIGN_FINISHED_CHECK), ["execute"]);
  assert.deepEqual(kindsWith(REVIEW_WITH_DESIGN), ["spec_review"]);
  assert.deepEqual(kindsWith(FIX_WITH_DESIGN), ["spec_fix"]);
  assert.deepEqual(kindsWith(DESIGN_RULES), ["design"]);
});

test("仕様は「仕様書」と呼び、フォルダの .md とは呼ばない（仕様書が HTML のタスクで、設計書を仕様と取り違えないため。進みを書く更新記録は .md）", () => {
  for (const kind of TASK_PROMPT_KINDS) assert.doesNotMatch(DEFAULT_TASK_PROMPTS[kind].replaceAll("フォルダの .md の更新記録", ""), / \.md/, kind);
});

test("保存した文に既定を重ねる（変えたものは custom。並びは頼み方の種類の順）", () => {
  const prompts = taskPromptsOf(new Map([["execute", "実行して {番号}"]]));
  assert.deepEqual(
    prompts.map((p) => [p.kind, p.custom]),
    [
      ["spec_review", false],
      ["spec_fix", false],
      ["design", false],
      ["execute", true],
      ["continue", false],
      ["review", false],
      ["review_fix", false],
    ],
  );
  assert.equal(prompts[3]?.text, "実行して {番号}");
  assert.equal(prompts[0]?.text, DEFAULT_TASK_PROMPTS.spec_review);
});

test("いまない言葉: 差し込みでタスクのフォルダの直下を指す、前の名前の設計書とレビューのファイルも拾う（いまの名前とほかのフォルダは拾わない）", () => {
  assert.deepEqual(stalePromptWordsOf("{フォルダ}/設計.md と {フォルダ}/仕様レビュー.md を読む"), ["設計.md", "仕様レビュー.md"]);
  assert.deepEqual(stalePromptWordsOf("{フォルダ}/設計/設計.md と docs/設計.md を読む"), ["設計/設計.md"]);
  assert.deepEqual(stalePromptWordsOf("{フォルダ}/_design/design.md と {フォルダ}/_spec-reviews/spec-review-1.md を読む"), []);
});

test("いまない言葉（stalePromptWordsOf）: 前の状態の id と、edit_task の知らない種類を文に出た順で拾う。いまの id・種類と、いまの id の中の一部は拾わない", () => {
  // 前の Kickoff の既定の文にあった書き方
  const old =
    "edit_task の write_review_steps で観点を書きます。選んだ指摘の対応を全部終えたら、edit_task の state でレビュー待ち（review_waiting）に戻してください。review_waiting のまま、running";
  assert.deepEqual(stalePromptWordsOf(old), ["write_review_steps", "review_waiting", "running"]);
  assert.deepEqual(stalePromptWordsOf("edit_task の write_viewpoints・edit_task の state で実装後レビュー修正中（impl_review_fixing）、impl_reviewing・spec_reviewing"), []);
  for (const kind of TASK_PROMPT_KINDS) assert.deepEqual(stalePromptWordsOf(DEFAULT_TASK_PROMPTS[kind]), [], kind);
});

test("いまない言葉: ステップのリストの前の名前「直し N」も拾う。直すことを表す文と、ほかの動詞に続く「直し」は拾わない", () => {
  assert.deepEqual(stalePromptWordsOf("いまのリスト（「直し N」）に書きます。いまの直し 2 の続きも、直し N のとおりに"), ["直し N", "直し 2"]);
  assert.deepEqual(stalePromptWordsOf("指摘を直してください。見直し 2 回・取り直し 3 回・やり直し 1 回・書き直し 2 回。直し方 2 つ。修正 N"), []);
  assert.deepEqual(stalePromptWordsOf("読み直し 2 回・手直し 2 件・組み直し 1 回。指摘を直し 1 件ごとにコミット。1 つずつ直し 12 件を終える。直し\n1. 始めに"), []);
});

test("いまない言葉: 設計書とレビューのファイルの前の名前も拾う。前のフォルダの中のものはフォルダごと拾う。ほかのファイルの名前は拾わない", () => {
  assert.deepEqual(
    stalePromptWordsOf("設計はフォルダの「設計.md」に書きます。前の名前（「実装設計.md」「設計書.md」「設計と実装計画.md」）。フォルダの設計.md"),
    ["設計.md", "実装設計.md", "設計書.md", "設計と実装計画.md"],
  );
  assert.deepEqual(stalePromptWordsOf("「仕様レビュー.md」（2 回目からは「仕様レビュー 2.md」）、実装後レビュー.md・実装後レビュー N.md・レビュー 3.md"), [
    "仕様レビュー.md",
    "仕様レビュー 2.md",
    "実装後レビュー.md",
    "実装後レビュー N.md",
    "レビュー 3.md",
  ]);
  assert.deepEqual(stalePromptWordsOf("「設計/設計.md」と、仕様レビュー/仕様レビュー 1 回目.md・実装後レビュー/実装後レビュー N 回目.md"), ["設計/設計.md", "仕様レビュー/仕様レビュー 1 回目.md", "実装後レビュー/実装後レビュー N 回目.md"]);
  assert.deepEqual(stalePromptWordsOf("docs/設計.md・docs/設計/設計.md・基本設計.md・設計の下書き.md・コードレビュー.md"), []);
});
