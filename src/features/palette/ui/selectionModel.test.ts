import assert from "node:assert/strict";
import { test } from "vitest";
import { nextSelection, orderOf, type SelectionState } from "./selectionModel";

const state = (keys: readonly string[], selected: string | undefined, over: Partial<SelectionState> = {}): SelectionState => ({
  query: "あたらしい",
  targetKey: "chats,commands",
  order: orderOf(keys),
  selected,
  caughtUp: true,
  ...over,
});

test("打った言葉・ピルを変えたら先頭を選ぶ", () => {
  const prev = state(["a", "b"], "b", { query: "あ" });
  assert.deepEqual(nextSelection(prev, state(["b", "c"], "c")), { index: 0, held: state(["b", "c"], "b") });
  const pills = nextSelection(state(["a", "b"], "b"), state(["a", "b"], "b", { targetKey: "chats" }));
  assert.equal(pills.index, 0);
  assert.equal(pills.held.selected, "a");
});

test("打った直後の前の言葉の行で並べた描画のあと、届き直した並びの先頭を選び直す（名前がぴったりの操作が上に入っても 2 行目を選ばない）", () => {
  // 1 回目: 操作の行はまだ前の言葉（何も打たない）のもので空。設定の行だけで並べる
  const first = nextSelection(state([], undefined, { query: "" }), state(["setting-a", "setting-b"], "setting-a", { caughtUp: false }));
  assert.equal(first.index, 0);
  assert.equal(first.held.selected, "setting-a");
  // 2 回目（描く前）: 操作の行が届き直して先頭に入る
  const second = nextSelection(first.held, state(["cmd-chat.new", "setting-a", "setting-b"], "cmd-chat.new"));
  assert.deepEqual(second, { index: 0, held: state(["cmd-chat.new", "setting-a", "setting-b"], "cmd-chat.new") });
});

test("届き直したあとに行が上に入っても、見えていた同じ行を選び続ける", () => {
  const prev = state(["a", "b"], "a");
  assert.deepEqual(nextSelection(prev, state(["late", "a", "b"], "late")), { index: 1, held: state(["late", "a", "b"], "a") });
});

test("選んでいた行がなくなったら位置のまま・並びが変わらなければ選び直した行を覚える", () => {
  assert.deepEqual(nextSelection(state(["a", "b"], "b"), state(["a", "c"], "c")), { index: null, held: state(["a", "c"], "c") });
  assert.deepEqual(nextSelection(state(["a", "b"], "a"), state(["a", "b"], "b")), { index: null, held: state(["a", "b"], "b") });
});

test("対象が届き直さないまま（持ち主の節が投げた）でも、↑↓ で選び直した行は先頭へ戻さない", () => {
  const stuck = { caughtUp: false };
  assert.deepEqual(nextSelection(state(["a", "b"], "a", stuck), state(["a", "b"], "b", stuck)), { index: null, held: state(["a", "b"], "b", stuck) });
});
