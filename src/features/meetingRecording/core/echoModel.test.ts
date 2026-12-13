import assert from "node:assert/strict";
import { test } from "vitest";
import { dropEchoes, echoOverlap } from "./echoModel";
import type { Utterance } from "./transcriptModel";

const u = (side: Utterance["side"], from: number, to: number, text: string): Utterance => ({ side, startMs: from * 1000, endMs: to * 1000, text, tokens: [] });

test("重なり: マイクの側の文の 2 文字の組のうち、アプリの側にもある割合（句読点・空白・全角半角はそろえる）", () => {
  assert.equal(echoOverlap("今日は晴れです。", "今日は 晴れです"), 1);
  assert.equal(echoOverlap("ＡＢＣ", "abc"), 1);
  assert.equal(echoOverlap("はい", "いいえ"), 0);
  // 1 文字の発言は見分けられないので重ならない扱い（残す）
  assert.equal(echoOverlap("え", "え"), 0);
});

test("二重の落とし方: 前後 3 秒のアプリの側の文と 0.6 以上重なる行だけを消し、0.3〜0.6 は迷う行として残す", () => {
  const app = [u("app", 10, 14, "それでは次の議題に移りたいと思います"), u("app", 20, 23, "来週の予定を確認しましょう")];
  const echo = u("mic", 10.4, 14.2, "それでは次の議題に移りたいと思います");
  const partial = u("mic", 22.5, 25, "予定を確認したいけど、私は来週いない");
  const own = u("mic", 30, 32, "私からは以上です");
  const result = dropEchoes([echo, partial, own], app);
  assert.deepEqual(result.dropped, [echo]);
  assert.deepEqual(result.kept, [partial, own]);
  assert.deepEqual(result.ambiguous, [partial]);
});

test("二重の落とし方: 3 秒より離れたアプリの側の同じ文では消さない（たまたま同じ言葉を言っただけ）", () => {
  const result = dropEchoes([u("mic", 40, 41, "ありがとうございます")], [u("app", 30, 31, "ありがとうございます")]);
  assert.equal(result.dropped.length, 0);
});
