import assert from "node:assert/strict";
import { test } from "vitest";
import { tipProps } from "./HoverTip";

test("tipProps: 「名前（説明）」は見出しと説明に分ける", () => {
  assert.deepEqual(tipProps("表示項目（カード・リストの行に出す項目）"), { "data-tip-title": "表示項目", "data-tip": "カード・リストの行に出す項目" });
  // 説明の中の括弧はそのまま
  assert.deepEqual(tipProps("名前（説明（補足））"), { "data-tip-title": "名前", "data-tip": "説明（補足）" });
});

test("tipProps: 括弧のあとに文が続くときは、文の終わりの括弧書きだけを説明にする（説明の括弧を崩さない）", () => {
  assert.deepEqual(tipProps("状態（作業中・回答待ち）で分ける（押すたびにオン・オフ）"), { "data-tip-title": "状態（作業中・回答待ち）で分ける", "data-tip": "押すたびにオン・オフ" });
});

test("tipProps: 終わりが括弧書きでない・見出しか説明が空なら、全体を説明にする（keys があれば見出しにしてキーを添える）", () => {
  assert.deepEqual(tipProps("作業場所（ブランチ）ごとのレーンに分ける"), { "data-tip": "作業場所（ブランチ）ごとのレーンに分ける" });
  assert.deepEqual(tipProps("（説明だけ）"), { "data-tip": "（説明だけ）" });
  assert.deepEqual(tipProps("名前（）"), { "data-tip": "名前（）" });
  assert.deepEqual(tipProps("送る", "⌘↩"), { "data-tip-title": "送る", "data-tip": "", "data-tip-keys": "⌘↩" });
  assert.deepEqual(tipProps("送る（Enter）", "⌘↩"), { "data-tip-title": "送る", "data-tip": "Enter", "data-tip-keys": "⌘↩" });
});
