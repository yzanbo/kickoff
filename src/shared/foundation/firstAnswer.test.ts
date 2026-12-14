import assert from "node:assert/strict";
import { test } from "vitest";
import { firstAnswer } from "./firstAnswer";

test("firstAnswer: 最初に null でない答えを返し、後ろの登録は呼ばない", () => {
  const asked: string[] = [];
  const ask = (name: string, answer: string | null) => () => {
    asked.push(name);
    return answer;
  };
  assert.equal(firstAnswer([ask("a", null), ask("b", "理由"), ask("c", "別の理由")], (fn) => fn()), "理由");
  assert.deepEqual(asked, ["a", "b"]);
});

test("firstAnswer: 空の文字も答えとして返す（null だけを「答えなし」とする）", () => {
  assert.equal(firstAnswer(["", "x"], (s) => s), "");
});

test("firstAnswer: 登録がない・どれも null なら null", () => {
  assert.equal(firstAnswer([], () => "x"), null);
  assert.equal(firstAnswer([1, 2], () => null), null);
});
