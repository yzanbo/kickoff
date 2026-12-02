import assert from "node:assert/strict";
import { test } from "vitest";
import type { AgentState } from "@shared/chat/types";
import { cardActionOf, cardLineOf, isFoldedCard, splitCards, type CardLineInput } from "./cardModel";

const describeTool = (name: string, input: Record<string, unknown>) => `${name} ${String(input.file_path ?? "")}`.trim();
const line = (patch: Partial<CardLineInput> & Pick<CardLineInput, "state">) => cardLineOf({ approval: null, card: null, error: null, describeTool, ...patch });
const reply = { turn_event_id: 20, excerpt: "原因は A でした。" };
const handed = { turn_event_id: 20, via: "composer" as const, at: "t", parent_event_id: null };

test("2 行目: 回答待ちは聞かれていること（質問は最初の質問の文、承認は見出し・なければ呼び出し）", () => {
  const question = { kind: "question" as const, tool_name: "AskUserQuestion", input: { questions: [{ question: "戻しますか？\n延長しますか？" }, { question: "2 問目" }] } };
  assert.deepEqual(line({ state: "needs_input", approval: question }), { kind: "question", text: "戻しますか？ 延長しますか？" });
  const titled = { kind: "permission" as const, tool_name: "Bash", input: { command: "rm" }, title: "コマンドを実行しようとしています" };
  assert.deepEqual(line({ state: "needs_input", approval: titled }), { kind: "approval", text: "コマンドを実行しようとしています" });
  const plain = { kind: "permission" as const, tool_name: "Write", input: { file_path: "a.ts" } };
  assert.deepEqual(line({ state: "needs_input", approval: plain }), { kind: "approval", text: "Write a.ts" });
});

test("2 行目: 作業中はいまの動き、失敗は理由、終わったら結論の書き出し。出すものがなければ null", () => {
  const card = { activity: { name: "Read", input: { file_path: "src/a.ts" } }, reply, failure: "通信が切れました" };
  assert.deepEqual(line({ state: "running", card }), { kind: "activity", text: "Read src/a.ts" });
  assert.deepEqual(line({ state: "running", card: { ...card, activity: null } }), { kind: "activity", text: "考えています" });
  assert.deepEqual(line({ state: "failed", card }), { kind: "failure", text: "通信が切れました" });
  // 要約がまだ届いていなければ、チャットの行の失敗の文
  assert.deepEqual(line({ state: "failed", error: "上限に達しました" }), { kind: "failure", text: "上限に達しました" });
  assert.deepEqual(line({ state: "unread", card }), { kind: "reply", text: "原因は A でした。" });
  assert.deepEqual(line({ state: "read", card }), { kind: "reply", text: "原因は A でした。" });
  assert.equal(line({ state: "read", card: { ...card, reply: null } }), null);
  assert.equal(line({ state: "failed" }), null);
});

test("目立たせる操作: 回答待ち = 答える / 失敗 = 再開 / まだ渡していない答えがある = 親チャットに渡す / 作業中・渡し終えた = なし", () => {
  assert.equal(cardActionOf("needs_input", null, false), "answer");
  assert.equal(cardActionOf("failed", null, false), "resume");
  assert.equal(cardActionOf("running", { reply, handed: null }, false), null);
  assert.equal(cardActionOf("unread", { reply, handed: null }, false), "hand");
  assert.equal(cardActionOf("read", { reply, handed }, false), null);
  assert.equal(cardActionOf("read", { reply: { ...reply, turn_event_id: 30 }, handed }, false), "hand", "渡したあとに新しい答えがある");
  assert.equal(cardActionOf("read", { reply: null, handed: null }, false), null);
  // アーカイブした子チャットからは渡さない・再開しない（回答待ちには答えられる）
  assert.equal(cardActionOf("read", { reply, handed: null }, true), null);
  assert.equal(cardActionOf("failed", null, true), null);
  assert.equal(cardActionOf("needs_input", null, true), "answer");
});

test("畳む: アーカイブした・親へ渡し終えた子チャットだけ。読んだだけ・渡したあとに新しい答えがある・呼ばれている・動いているものは畳まない", () => {
  assert.equal(isFoldedCard("read", { reply, handed: null }, false), false, "読んだだけでは畳まない");
  assert.equal(isFoldedCard("read", { reply, handed }, false), true);
  assert.equal(isFoldedCard("unread", { reply: { ...reply, turn_event_id: 30 }, handed }, false), false);
  assert.equal(isFoldedCard("read", null, true), true);
  assert.equal(isFoldedCard("needs_input", { reply, handed }, true), false);
  assert.equal(isFoldedCard("running", { reply, handed }, false), false);
  assert.equal(isFoldedCard("failed", { reply, handed }, false), false);
});

test("同じ記録の下の子チャット: 上限までは全部、超えたら見てほしい順に選んで作った順に並べ、残りを「ほか」に分ける", () => {
  const chats = [1, 2, 3, 4, 5].map((id) => ({ id }));
  const states: Record<number, AgentState> = { 1: "read", 2: "read", 3: "running", 4: "needs_input", 5: "unread" };
  const stateOf = (c: { id: number }) => states[c.id];
  assert.deepEqual(splitCards(chats.slice(0, 3), stateOf), { shown: chats.slice(0, 3), more: [] });
  const { shown, more } = splitCards(chats, stateOf);
  assert.deepEqual([shown.map((c) => c.id), more.map((c) => c.id)], [[3, 4, 5], [1, 2]]);
});
