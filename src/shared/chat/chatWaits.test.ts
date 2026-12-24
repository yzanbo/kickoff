import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "./chatTask";
import { openWaitsOf, waitsLabel, waitsTip, type ChatTaskWait } from "./chatWaits";

const wait = (number: number, state: TaskState | null = "implementing", patch: Partial<ChatTaskWait> = {}): ChatTaskWait => ({ number, name: state === null ? null : `名前${number}`, state, reason: null, ...patch });
const numbers = (list: readonly ChatTaskWait[]) => list.map((w) => w.number);

test("数えるのは完了していない相手だけ（取消・見つからないは残す）。番号の順に並べる", () => {
  const waits = [wait(143), wait(9, "done"), wait(126, "cancelled"), wait(7, null)];
  assert.deepEqual(numbers(openWaitsOf({ state: "design_checking", waits })), [7, 126, 143]);
  assert.deepEqual(numbers(waits), [143, 9, 126, 7], "元の並びは変えない");
});

test("待つ側が完了・取消なら数えない。待ちの項目がない（古い本体）なら待ちなし", () => {
  for (const state of ["done", "cancelled"] as const) assert.deepEqual(openWaitsOf({ state, waits: [wait(1)] }), []);
  assert.deepEqual(openWaitsOf({ state: "implementing" }), []);
});

test("印の文: 2 つまでは番号を並べ、3 つ以上は縮める", () => {
  assert.equal(waitsLabel([]), "");
  assert.equal(waitsLabel([wait(126)]), "0126 の完了待ち");
  assert.equal(waitsLabel([wait(126), wait(143)]), "0126・0143 の完了待ち");
  assert.equal(waitsLabel([wait(126), wait(143), wait(147)]), "0126 ほか 2 件の完了待ち");
});

test("乗せた説明: 番号・名前・状態と理由。長い理由は省く", () => {
  const long = "あ".repeat(61);
  assert.equal(waitsTip([wait(126, "impl_review_fixing", { reason: "同じ画面を直すため" }), wait(143)]), "0126 名前126（実装後レビュー修正中）\n　同じ画面を直すため\n0143 名前143（実装中）");
  assert.equal(waitsTip([wait(1, "implementing", { reason: long })]), `0001 名前1（実装中）\n　${"あ".repeat(59)}…`);
});

test("乗せた説明: 見つからない相手と、知らない状態（新しい本体につないだスマホ）", () => {
  assert.equal(waitsTip([wait(5, null)]), "0005（見つかりません）");
  assert.equal(waitsTip([{ ...wait(5), state: "new_state" as TaskState }]), "0005 名前5");
});
