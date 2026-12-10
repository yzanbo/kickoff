import assert from "node:assert/strict";
import { test } from "vitest";
import { aiToolId } from "@shared/foundation/aiToolView";
import { proposalIdOf, proposalMark, proposalNoteOf, TASK_TOOLS } from "./tools";

test("確かめの印: 結果の文から確かめの ID を読み、印がなければ null", () => {
  assert.equal(proposalIdOf(`0063 の確かめを出しました${proposalMark(7)}`), 7);
  assert.equal(proposalIdOf("0063 を読みました"), null);
});

test("カードを出さない所の添え書き: propose_task で確かめを出せたときだけ（パソコンのカードと同じ条件）", () => {
  const propose = aiToolId(TASK_TOOLS.propose);
  const shown = { content: `確かめを出しました${proposalMark(7)}`, is_error: false };
  assert.equal(proposalNoteOf(propose, shown), "パソコンのタスクの画面で押せます");
  // 失敗・印のない結果・ほかのツールには添えない
  assert.equal(proposalNoteOf(propose, { ...shown, is_error: true }), null);
  assert.equal(proposalNoteOf(propose, { content: "出せませんでした", is_error: false }), null);
  assert.equal(proposalNoteOf(aiToolId(TASK_TOOLS.read), shown), null);
});
