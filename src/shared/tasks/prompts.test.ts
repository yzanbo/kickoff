import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { DEFAULT_TASK_PROMPTS, IMPL_REVIEW_FOCUS, isTaskPromptKind, renderTaskPrompt, TASK_PROMPT_KIND_LABELS, TASK_PROMPT_KINDS, TASK_PROMPT_PLACEHOLDERS, taskPromptsOf, type TaskPromptKind } from "./prompts";

test("頼み方の種類は 6 つ（調べるはない）。名前は ⚙ の欄とボタンの名前", () => {
  assert.deepEqual(
    TASK_PROMPT_KINDS.map((k) => TASK_PROMPT_KIND_LABELS[k]),
    ["仕様レビュー開始", "仕様修正開始", "実行する", "続ける", "実装後レビューを頼む", "実装後レビュー指摘を直す"],
  );
  assert.equal(isTaskPromptKind("spec_review"), true);
  assert.equal(isTaskPromptKind("research"), false);
  assert.equal(isTaskPromptKind("done"), false);
});

test("差し込みは番号（4 桁）・名前・フォルダの場所に入れ替え、同じ差し込みが何度あってもすべて入れ替える。知らない {…} はそのまま", () => {
  const task = { number: 63, name: "ツールパネルでタスクを管理する", folder: "0063_ツールパネルでタスクを管理する" };
  assert.equal(
    renderTaskPrompt("{番号} {名前}（{フォルダ}）{番号} {日付} {名前", task),
    "0063 ツールパネルでタスクを管理する（タスク/0063_ツールパネルでタスクを管理する）0063 {日付} {名前",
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
    assert.match(text, /^ノートフォルダの「タスク\/0007_名前」にあるタスク 0007「名前」/, kind);
    assert.ok(!/[{}]/.test(text), kind);
    assert.ok(text.includes("途中まで済んでいれば"), kind);
  }
});

test("既定の文は、終えたときに移す状態を id で書く（AI が edit_task の state に渡す値）", () => {
  const ends: [TaskPromptKind, TaskState][] = [
    ["spec_review", "spec_review_checking"],
    ["spec_fix", "spec_review_fixed"],
    ["execute", "impl_review_waiting"],
    ["review", "impl_review_checking"],
    ["review_fix", "impl_review_fixed"],
  ];
  for (const [kind, state] of ends) assert.ok(DEFAULT_TASK_PROMPTS[kind].includes(`（${state}）`), kind);
  // 続けるは、実装中と実装後レビュー修正中のどちらの［続ける］でも送るので、両方の終わり方を書く
  assert.ok(DEFAULT_TASK_PROMPTS.continue.includes("（impl_review_waiting）") && DEFAULT_TASK_PROMPTS.continue.includes("（impl_review_fixed）"));
  // ステップを書く頼み方は、書けたら作業の状態へ移す
  assert.ok(DEFAULT_TASK_PROMPTS.execute.includes("（implementing）"));
  assert.ok(DEFAULT_TASK_PROMPTS.review_fix.includes("（impl_review_fixing）"));
});

test("実装後レビューの頼み方だけに、コードの部分と仕様の部分で見ることと、直す先の書き方を入れる", () => {
  assert.ok(DEFAULT_TASK_PROMPTS.review.includes(IMPL_REVIEW_FOCUS));
  for (const kind of TASK_PROMPT_KINDS.filter((k) => k !== "review")) assert.ok(!DEFAULT_TASK_PROMPTS[kind].includes(IMPL_REVIEW_FOCUS), kind);
});

test("保存した文に既定を重ねる（変えたものは custom。並びは頼み方の種類の順）", () => {
  const prompts = taskPromptsOf(new Map([["execute", "実行して {番号}"]]));
  assert.deepEqual(
    prompts.map((p) => [p.kind, p.custom]),
    [
      ["spec_review", false],
      ["spec_fix", false],
      ["execute", true],
      ["continue", false],
      ["review", false],
      ["review_fix", false],
    ],
  );
  assert.equal(prompts[2]?.text, "実行して {番号}");
  assert.equal(prompts[0]?.text, DEFAULT_TASK_PROMPTS.spec_review);
});
