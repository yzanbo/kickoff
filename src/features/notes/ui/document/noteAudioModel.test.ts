import assert from "node:assert/strict";
import { test } from "vitest";
import { audioMomentOf, clockOf, playingLineOf } from "./noteAudioModel";

test("時刻のリンク: 音声のファイルの #t= だけを読み、ノートのフォルダからのパスにする（空白の %20 も戻す）", () => {
  assert.deepEqual(audioMomentOf("2026-12-13%2010-00.m4a#t=750.5", "録音/2026-12-13 10-00.md"), { audio: "録音/2026-12-13 10-00.m4a", ms: 750_500 });
  assert.deepEqual(audioMomentOf("../a.mp3#t=3", "録音/x.md"), { audio: "a.mp3", ms: 3000 });
  // #t= のない音声・音声でないファイル・外のページは鳴らさない
  assert.equal(audioMomentOf("a.m4a", "x.md"), null);
  assert.equal(audioMomentOf("a.png#t=3", "x.md"), null);
  assert.equal(audioMomentOf("https://example.com/a.m4a#t=3", "x.md"), null);
  assert.equal(audioMomentOf("../../a.m4a#t=3", "x.md"), null);
});

test("鳴っている行: その音声の時刻のリンクで始まる行のうち、時刻が鳴っている所以下でいちばん遅いもの", () => {
  const text = [
    "# 会議",
    "## 文字起こし",
    "[0:00:01](会議.m4a#t=1) 話者 1: はじめます",
    "[0:00:05](会議.m4a#t=5) 話者 2: はい",
    "[0:00:09](会議-続き2.m4a#t=0) 続きです",
    "- [0:00:12](会議.m4a#t=12) リストの中",
  ].join("\n");
  assert.equal(playingLineOf(text, "録音/会議.md", { audio: "録音/会議.m4a", ms: 0 }), null);
  assert.equal(playingLineOf(text, "録音/会議.md", { audio: "録音/会議.m4a", ms: 4000 }), 3);
  assert.equal(playingLineOf(text, "録音/会議.md", { audio: "録音/会議.m4a", ms: 11_000 }), 4);
  assert.equal(playingLineOf(text, "録音/会議.md", { audio: "録音/会議.m4a", ms: 20_000 }), 6);
  assert.equal(playingLineOf(text, "録音/会議.md", { audio: "録音/会議-続き2.m4a", ms: 1 }), 5);
});

test("再生のバーの時刻: 時は桁を詰めず、読めない値は 0", () => {
  assert.equal(clockOf(750.9), "0:12:30");
  assert.equal(clockOf(3725), "1:02:05");
  assert.equal(clockOf(Number.NaN), "0:00:00");
});
