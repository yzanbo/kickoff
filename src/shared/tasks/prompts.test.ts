import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { DEFAULT_TASK_PROMPTS, isTaskPromptKind, promptButtonLabel, promptKindOf, renderTaskPrompt, TASK_PROMPT_KINDS, TASK_PROMPT_PLACEHOLDERS, taskPromptsOf } from "./prompts";

test("状態のボタンの頼み方: 検討中は調べる・実行待ちは実行する・実行中は続ける・レビュー待ちとレビュー中はレビュー。確認待ち・完了・取消は頼まない", () => {
  assert.deepEqual(
    TASK_STATES.map((s) => promptKindOf(s)),
    ["research", "execute", "continue", "review", "review", null, "review_fix", null, null],
  );
  // レビュー中・レビュー指摘修正中のボタンは「続ける」
  assert.deepEqual(
    TASK_STATES.map((s) => promptButtonLabel(s)),
    ["調べる", "実行する", "続ける", "レビューを頼む", "続ける", null, "続ける", null, null],
  );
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
