import assert from "node:assert/strict";
import { test } from "vitest";
import { matchesWords, queryWords, taskNumberTexts } from "./search";

test("探す文は空白で言葉に分け、大文字と小文字・全角と半角をそろえる", () => {
  assert.deepEqual(queryWords("  ＡＢｃ　サイドバー "), ["abc", "サイドバー"]);
  assert.deepEqual(queryWords("   "), []);
});

test("言葉がどれも、どれかの文に入っていれば当たり（言葉ごとに別の文でもよい）", () => {
  assert.equal(matchesWords(queryWords("幅 覚える"), ["サイドバーの幅", null, "覚える"]), true);
  assert.equal(matchesWords(queryWords("幅 消す"), ["サイドバーの幅", "覚える"]), false);
  assert.equal(matchesWords([], ["何でも"]), true);
});

test("番号は 4 桁と数のどちらの書き方でも当たる", () => {
  assert.equal(matchesWords(queryWords("63"), taskNumberTexts(63)), true);
  assert.equal(matchesWords(queryWords("0063"), taskNumberTexts(63)), true);
  assert.equal(matchesWords(queryWords("0064"), taskNumberTexts(63)), false);
  assert.equal(matchesWords(queryWords("10000"), taskNumberTexts(10000)), true);
});
