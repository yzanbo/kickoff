import assert from "node:assert/strict";
import { test } from "vitest";
import { blurOutcome, clampSelection, createFieldMemory, settleOutcome, type FieldSelection } from "./fieldMemory";

const sel = (start: number, end = start): FieldSelection => ({ start, end, direction: "none", scrollTop: 0 });

test("blurOutcome: 窓が後ろに回っただけならピントがあるまま、欄が隠れていれば離れた、ほかの書く欄へ移ったら忘れ、ボタンなどは操作の終わりを待つ", () => {
  assert.equal(blurOutcome({ windowFocused: false, shown: false, toField: false }), "keep");
  assert.equal(blurOutcome({ windowFocused: true, shown: false, toField: true }), "leave");
  assert.equal(blurOutcome({ windowFocused: true, shown: true, toField: true }), "none");
  assert.equal(blurOutcome({ windowFocused: true, shown: true, toField: false }), "wait");
});

test("settleOutcome: タブのボタンを押して欄が外れた・隠れたなら離れた、見えたままなら忘れる。待っていなければ何もしない", () => {
  assert.equal(settleOutcome({ state: "pending", connected: false, shown: false }), "leave");
  assert.equal(settleOutcome({ state: "pending", connected: true, shown: false }), "leave");
  assert.equal(settleOutcome({ state: "pending", connected: true, shown: true }), "none");
  // 待つ間に欄へ戻った・もう離れたとして扱った
  assert.equal(settleOutcome({ state: "focused", connected: true, shown: false }), "same");
  assert.equal(settleOutcome({ state: "none", connected: true, shown: true }), "same");
});

test("clampSelection: 離れている間に文が短くなったら、文の長さに収める（向きとスクロールはそのまま）", () => {
  assert.deepEqual(clampSelection(sel(3, 8), 10), sel(3, 8));
  assert.deepEqual(clampSelection({ ...sel(7, 12), direction: "backward", scrollTop: 40 }, 5), { start: 5, end: 5, direction: "backward", scrollTop: 40 });
  assert.deepEqual(clampSelection(sel(-2, 1), 4), sel(0, 1));
  assert.deepEqual(clampSelection(sel(4, 2), 9), sel(4, 4));
});

test("createFieldMemory: 鍵ごとに覚え、取り出したら消える。戻した欄は次にピントが外れるまで「戻したばかり」", () => {
  const memory = createFieldMemory();
  assert.equal(memory.take("a"), undefined);
  assert.equal(memory.wasRestored("a"), false);
  memory.remember("a", sel(2));
  memory.remember("b", sel(5, 9));
  assert.equal(memory.has("a"), true);
  assert.deepEqual(memory.take("a"), sel(2));
  assert.equal(memory.has("a"), false);
  assert.equal(memory.take("a"), undefined);
  assert.equal(memory.wasRestored("a"), true);
  assert.equal(memory.wasRestored("b"), false);
  memory.settle("a");
  assert.equal(memory.wasRestored("a"), false);
  // 同じ鍵で覚え直したら新しい方
  memory.remember("b", sel(1));
  assert.deepEqual(memory.take("b"), sel(1));
});
