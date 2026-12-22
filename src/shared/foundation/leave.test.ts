import assert from "node:assert/strict";
import { test } from "vitest";
import { leavePlan, leaveQuestions, lostOnExit, mustAskOnExit, stampOf, type LeaveItem } from "./leave";

const item = (o: Partial<LeaveItem> = {}): LeaveItem => ({ window: 1, key: "1:a.md", step: "body", title: "a.md", stamp: "s1", exit: "ask", kept: false, ...o });

test("leaveQuestions: 文書ごとに 1 回だけ聞く。本文と題名は種類が違うので、文の違いに数えない", () => {
  const [note, other, ...rest] = leaveQuestions([item(), item({ step: "name", stamp: "t1" }), item({ window: 2 }), item({ key: "1:b.md", title: "b.md" })]);
  assert.equal(rest.length, 0);
  assert.equal(note.items.length, 3);
  assert.equal(note.variants.length, 1);
  assert.equal(other.title, "b.md");
});

test("leaveQuestions: 同じ文書の文が 2 か所で違えば、どちらを残すかを聞けるように並べる", () => {
  const [q] = leaveQuestions([item(), item({ window: 2, stamp: "s2" }), item({ window: 3, stamp: "s2" })]);
  assert.deepEqual(q.variants.map((v) => v.stamp), ["s1", "s2"]);
});

test("leavePlan: 保存は confirm → body → name の順。同じ文は 1 回だけ保存し、ほかの所はそろえる", () => {
  const items = [item({ step: "name", stamp: "t1" }), item(), item({ window: 2 }), item({ key: "db", step: "confirm" })];
  const { saves, drops } = leavePlan(leaveQuestions(items).map((question) => ({ question, answer: { kind: "save", pick: question.items[0] } })));
  assert.deepEqual(saves.map((s) => s.item.step), ["confirm", "body", "name"]);
  assert.deepEqual(saves[1].same.map((i) => i.window), [2]);
  assert.deepEqual(drops, []);
});

test("leavePlan: 文が違えば選んだ所のものを保存し、ほかは最後に捨てる。保存しないなら全部捨てる", () => {
  const [question] = leaveQuestions([item(), item({ window: 2, stamp: "s2" })]);
  const picked = leavePlan([{ question, answer: { kind: "save", pick: question.variants[1] } }]);
  assert.equal(picked.saves[0].item.window, 2);
  assert.deepEqual(picked.drops.map((i) => i.window), [1]);
  const none = leavePlan([{ question, answer: { kind: "discard" } }]);
  assert.equal(none.saves.length, 0);
  assert.equal(none.drops.length, 2);
});

test("アプリを終えるとき: 残る扱いの文書も、控えに残っていなければ聞く。残っていれば聞かず、聞けない終わり方でも消えない", () => {
  assert.equal(mustAskOnExit(item({ exit: "keep", kept: true })), false);
  assert.equal(mustAskOnExit(item({ exit: "keep", kept: false })), true);
  assert.equal(mustAskOnExit(item({ exit: "ask", kept: true })), true);
  assert.equal(lostOnExit(item({ exit: "ask", kept: true })), false);
  assert.equal(lostOnExit(item({ exit: "ask", kept: false })), true);
});

test("stampOf: 同じ文は同じ、1 文字でも違えば違う", () => {
  assert.equal(stampOf("書きかけ"), stampOf("書きかけ"));
  assert.notEqual(stampOf("書きかけ"), stampOf("書きがけ"));
  assert.notEqual(stampOf(""), stampOf(" "));
});
