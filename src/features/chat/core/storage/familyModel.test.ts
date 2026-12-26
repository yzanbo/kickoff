import assert from "node:assert/strict";
import { test } from "vitest";
import { chatFamilies } from "./familyModel";

const chat = (id: number, parent_chat_id: number | null = null) => ({ id, parent_chat_id });
const shape = (families: ReturnType<typeof chatFamilies<{ id: number; parent_chat_id: number | null }>>) => families.map((f) => [f.root.id, f.below.map((c) => c.id), f.trashed_items]);

test("子・孫はいちばん上の親にまとめ、先に別にゴミ箱へ入れた子は、行の ID だけを持つ", () => {
  const trashed = [
    { ...chat(4, 2), trashed_with: "a" },
    { ...chat(5, 4), trashed_with: "a" },
    { ...chat(6, 1), trashed_with: "b" },
  ];
  assert.deepEqual(shape(chatFamilies([chat(1), chat(2, 1), chat(3, 2), chat(9)], trashed)), [
    [1, [2, 3], ["a", "b"]],
    [9, [], []],
  ]);
});

test("親がゴミ箱にある・もうないチャットは、親のないチャットになる（その下のゴミ箱の行は、そこで数える）", () => {
  const trashed = [{ ...chat(1), trashed_with: "a" }, { ...chat(7, 2), trashed_with: "b" }];
  assert.deepEqual(shape(chatFamilies([chat(2, 1), chat(3, 99)], trashed)), [
    [2, [], ["b"]],
    [3, [], []],
  ]);
});
