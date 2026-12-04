import assert from "node:assert/strict";
import { test } from "vitest";
import { blurOutcome, causeOf, clampSelection, createFieldMemory, type FieldSelection } from "./fieldMemory";

const sel = (start: number, end = start): FieldSelection => ({ start, end, direction: "none", scrollTop: 0 });

test("blurOutcome: ウィンドウが後ろに回っただけならピントがあるまま、欄が隠れていれば離れた、ほかの書く欄・同じ画面の中・先が分からないなら忘れ、画面の外を押したら欄が隠れるまで待つ", () => {
  const base = { windowFocused: true, shown: true, toField: false };
  assert.equal(blurOutcome({ ...base, windowFocused: false, shown: false, cause: "outside" }), "keep");
  assert.equal(blurOutcome({ ...base, shown: false, toField: true, cause: "inside" }), "leave");
  assert.equal(blurOutcome({ ...base, toField: true, cause: "outside" }), "none");
  assert.equal(blurOutcome({ ...base, cause: "inside" }), "none");
  assert.equal(blurOutcome({ ...base, cause: "unknown" }), "none");
  assert.equal(blurOutcome({ ...base, cause: "outside" }), "pending");
});

test("causeOf: 外れた先が欄の画面の入れ物の中か外か（入れ物がなければ画面全体 = 中、先がなければ分からない）", () => {
  const inner = {} as Node;
  const other = {} as Node;
  const scope = { contains: (node: Node) => node === inner };
  assert.equal(causeOf(scope, inner), "inside");
  assert.equal(causeOf(scope, other), "outside");
  assert.equal(causeOf(scope, null), "unknown");
  assert.equal(causeOf(null, other), "inside");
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
