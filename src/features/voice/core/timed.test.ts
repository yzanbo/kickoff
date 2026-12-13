// 時刻付きの文字起こしの読み方（whisper-cli の -ojf・kickoff-speech の transcribe-timed）
import assert from "node:assert/strict";
import { test } from "vitest";
import { parseSpeechTimed, parseWhisperTimed, whisperTimedArgs } from "./timed";

/** whisper-cli の -ojf の形（語の text はバイトのまま書かれる。テストでは UTF-8 のバイト列を latin1 の文字にして JSON に入れる） */
function whisperJson(segments: { from: number; to: number; tokens: { text: Buffer | string; from: number; to: number }[] }[]): Buffer {
  const latin = (t: Buffer | string) => (typeof t === "string" ? Buffer.from(t, "utf8") : t).toString("latin1");
  const doc = {
    transcription: segments.map((s) => ({
      offsets: { from: s.from, to: s.to },
      text: s.tokens.map((t) => latin(t.text)).join(""),
      tokens: s.tokens.map((t) => ({ text: latin(t.text), offsets: { from: t.from, to: t.to } })),
    })),
  };
  return Buffer.from(JSON.stringify(doc), "latin1");
}

test("whisper: 特別な語（[_BEG_]・[_TT_n]）を除き、語ごとの時刻と発言の時刻をそのまま返す", () => {
  const raw = whisperJson([
    {
      from: 0,
      to: 2000,
      tokens: [
        { text: "[_BEG_]", from: 0, to: 0 },
        { text: "お", from: 0, to: 180 },
        { text: "抹茶", from: 180, to: 900 },
        { text: "?", from: 900, to: 2000 },
        { text: "[_TT_100]", from: 2000, to: 2000 },
      ],
    },
  ]);
  assert.deepEqual(parseWhisperTimed(raw), [
    {
      startMs: 0,
      endMs: 2000,
      text: "お抹茶?",
      tokens: [
        { startMs: 0, endMs: 180, text: "お" },
        { startMs: 180, endMs: 900, text: "抹茶" },
        { startMs: 900, endMs: 2000, text: "?" },
      ],
    },
  ]);
});

test("whisper: 字の途中で分かれた語は次の語とつないで 1 語にし、時刻は最初の語の始めから最後の語の終わり", () => {
  const kanji = Buffer.from("龘", "utf8"); // 3 バイト
  const raw = whisperJson([
    {
      from: 1000,
      to: 3000,
      tokens: [
        { text: kanji.subarray(0, 2), from: 1000, to: 1200 },
        { text: kanji.subarray(2), from: 1200, to: 1500 },
        { text: "です", from: 1500, to: 3000 },
      ],
    },
  ]);
  const [seg] = parseWhisperTimed(raw);
  assert.equal(seg.text, "龘です");
  assert.deepEqual(seg.tokens, [
    { startMs: 1000, endMs: 1500, text: "龘" },
    { startMs: 1500, endMs: 3000, text: "です" },
  ]);
});

test("whisper: 無音の印だけの発言は落とし、印は語からも除く", () => {
  const raw = whisperJson([
    { from: 0, to: 1000, tokens: [{ text: "[BLANK_AUDIO]", from: 0, to: 1000 }] },
    {
      from: 1000,
      to: 2000,
      tokens: [
        { text: "(拍手)", from: 1000, to: 1300 },
        { text: "はい", from: 1300, to: 2000 },
      ],
    },
  ]);
  assert.deepEqual(
    parseWhisperTimed(raw).map((s) => [s.startMs, s.text, s.tokens.length]),
    [[1000, "はい", 1]],
  );
});

test("whisper: 語ごとの時刻つきの JSON（-ojf）を書かせ、途中経過は出させない", () => {
  const args = whisperTimedArgs({ model: "/m.bin", wav: "/a.wav", language: "ja", outBase: "/out/r", threads: 4 });
  assert.ok(args.includes("-ojf") && args.includes("-np"));
  assert.ok(!args.includes("-nt"));
  assert.deepEqual(args.slice(args.indexOf("-of"), args.indexOf("-of") + 2), ["-of", "/out/r"]);
});

test("macOS: 秒をミリ秒にし、空の発言と空の語は落とす", () => {
  const output = JSON.stringify({
    segments: [
      { start: 8.9399999, end: 10.26, text: " あ、はい ", tokens: [{ start: 8.94, end: 9.24, text: "あ" }, { start: 9.24, end: 9.3, text: " " }, { start: 9.3, end: 10.26, text: "はい" }] },
      { start: 11, end: 12, text: "", tokens: [] },
    ],
  });
  assert.deepEqual(parseSpeechTimed(output), [
    {
      startMs: 8940,
      endMs: 10260,
      text: "あ、はい",
      tokens: [
        { startMs: 8940, endMs: 9240, text: "あ" },
        { startMs: 9300, endMs: 10260, text: "はい" },
      ],
    },
  ]);
});
