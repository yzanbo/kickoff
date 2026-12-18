import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { DEFAULT_TASK_PROMPTS, isTaskPromptKind, promptButtonLabel, promptKindOf, renderTaskPrompt, TASK_PROMPT_KINDS, TASK_PROMPT_PLACEHOLDERS, taskPromptsOf } from "./prompts";

test("状態のボタンの頼み方: 仕様作成は調べる・実装待ちは実行する・実装中は続ける・実装後レビュー待ちと実装後レビュー中と実装後レビュー修正済みはレビュー。ボタンのない状態は頼まない", () => {
  const kinds = TASK_STATES.flatMap((s) => {
    const kind = promptKindOf(s);
    return kind === null ? [] : [`${s}:${kind}`];
  });
  assert.deepEqual(kinds, [
    "spec_writing:research",
    "impl_waiting:execute",
    "implementing:continue",
    "impl_review_waiting:review",
    "impl_reviewing:review",
    "impl_review_fixing:review_fix",
    "impl_review_fixed:review",
  ]);
  // 実装後レビュー中・実装後レビュー修正中のボタンは「続ける」
  const labels = TASK_STATES.flatMap((s) => {
    const label = promptButtonLabel(s);
    return label === null ? [] : [`${s}:${label}`];
  });
  assert.deepEqual(labels, [
    "spec_writing:調べる",
    "impl_waiting:実行する",
    "implementing:続ける",
    "impl_review_waiting:レビューを頼む",
    "impl_reviewing:続ける",
    "impl_review_fixing:続ける",
    "impl_review_fixed:レビューを頼む",
  ]);
  assert.equal(isTaskPromptKind("execute"), true);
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

test("既定の文はどれも差し込みを使い、入れ替えると {…} が残らない", () => {
  for (const kind of TASK_PROMPT_KINDS) {
    const text = renderTaskPrompt(DEFAULT_TASK_PROMPTS[kind], { number: 7, name: "名前", folder: "0007_名前" });
    assert.match(text, /^ノートフォルダの「タスク\/0007_名前」にあるタスク 0007「名前」/, kind);
    assert.ok(!/[{}]/.test(text), kind);
  }
});

test("保存した文に既定を重ねる（変えたものは custom。並びは調べる・実行する・続ける・レビューを頼む）", () => {
  const prompts = taskPromptsOf(new Map([["execute", "実行して {番号}"]]));
  assert.deepEqual(
    prompts.map((p) => [p.kind, p.custom]),
    [
      ["research", false],
      ["execute", true],
      ["continue", false],
      ["review", false],
      ["review_fix", false],
    ],
  );
  assert.equal(prompts[1]?.text, "実行して {番号}");
  assert.equal(prompts[0]?.text, DEFAULT_TASK_PROMPTS.research);
});
