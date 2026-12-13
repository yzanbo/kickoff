import assert from "node:assert/strict";
import { test } from "vitest";
import { cafChannelToWav, readCafHeader } from "./caf";
import { testCaf } from "./testing";
import { noteLinesOf, orderUtterances, speechWindow, untranscribedLineOf, utterancesOf } from "./transcriptModel";

test("区切りの範囲: 話し声の範囲の頭と尾に 0.3 秒の余白を付け、区切りの長さに収める。話し声がなければ起こさない", () => {
  assert.deepEqual(speechWindow([[2000, 5000], [9000, 12000]], 30_000), [1700, 12_300]);
  assert.deepEqual(speechWindow([[100, 29_900]], 30_000), [0, 30_000]);
  assert.equal(speechWindow([], 30_000), null);
});

test("区切りのつなぎ: 書き出した一部の頭（録音の頭から）を足して、左右の発言を時刻の順に 1 つの並びにする", () => {
  // 区切り 2（録音の 30 秒から）の、話し声の範囲の頭 1.7 秒から書き出して起こした
  const offset = 30_000 + 1700;
  const mic = utterancesOf("mic", [{ startMs: 0, endMs: 2000, text: "マイクの声", tokens: [{ startMs: 0, endMs: 2000, text: "マイクの声" }] }], offset);
  const app = utterancesOf("app", [{ startMs: 500, endMs: 1500, text: "相手の声", tokens: [] }, { startMs: 0, endMs: 400, text: "先", tokens: [] }], offset);
  const ordered = orderUtterances([...mic, ...app]);
  assert.deepEqual(ordered.map((u) => [u.side, u.startMs, u.text]), [["mic", 31_700, "マイクの声"], ["app", 31_700, "先"], ["app", 32_200, "相手の声"]]);
  assert.deepEqual(mic[0].tokens, [{ startMs: 31_700, endMs: 33_700, text: "マイクの声" }]);
  // 行の時刻: リンクは音声のファイルの頭から、見せる時刻はノート全体の経過（続きの音声は前の音声の長さを足す）
  assert.deepEqual(noteLinesOf(ordered.slice(0, 1), { audio: "会議-続き2.m4a", clockOffsetMs: 3_600_000 }), ["[1:00:31](会議-続き2.m4a#t=31.7) マイクの声"]);
  assert.equal(untranscribedLineOf({ start_ms: 30_000, end_ms: 60_000 }, { audio: "a.m4a", clockOffsetMs: 0 }), "（ここは起こせませんでした 0:00:30〜0:01:00）");
});

test("区切りのファイル: 録音のコマンドの CAF（16bit・左右）から片側の一部を 1 チャンネルの WAV にする", () => {
  // 1 秒 = 1000 フレームの速さで、左は i・右は -i
  const caf = testCaf({ sampleRate: 1000, frames: 3000, channels: 2, sample: (i, ch) => (ch === 0 ? i : -i) });
  const head = readCafHeader(caf);
  assert.equal(head.channels, 2);
  assert.equal(head.sampleRate, 1000);
  const wav = cafChannelToWav(caf, 1, 1000, 1500);
  assert.equal(wav.toString("latin1", 0, 4), "RIFF");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), 500 * 2);
  assert.equal(wav.readInt16LE(44), -1000);
  assert.equal(wav.readInt16LE(44 + 499 * 2), -1499);
  // 範囲はファイルの長さに収める
  assert.equal(cafChannelToWav(caf, 0, 2500, 9000).readUInt32LE(40), 500 * 2);
  assert.throws(() => cafChannelToWav(testCaf({ sampleRate: 1000, frames: 10, channels: 1, sample: () => 0 }), 1, 0, 10), /チャンネル 1 がありません/);
});
