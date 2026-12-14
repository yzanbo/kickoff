import assert from "node:assert/strict";
import { test } from "vitest";
import { assignSpeakers, labelTurns, renumberByUse, smoothTurns, type DiarTurn } from "./speakerModel";
import type { TimedToken, Utterance } from "./transcriptModel";

const s = (sec: number) => Math.round(sec * 1000);
const turn = (from: number, to: number, speaker: number): DiarTurn => ({ startMs: s(from), endMs: s(to), speaker });
const tok = (from: number, to: number, text: string): TimedToken => ({ startMs: s(from), endMs: s(to), text });
const utter = (tokens: TimedToken[]): Utterance => ({ side: "mic", startMs: tokens[0].startMs, endMs: tokens.at(-1)!.endMs, text: tokens.map((t) => t.text).join(""), tokens });

// 本物の動画の 65〜73 秒のような細切れ: Sortformer が 0.3〜0.4 秒の切れ端を挟み、2 行目の途中で話者が 2 回替わる
const FRAGMENTED: DiarTurn[] = [
  turn(64.8, 66.9, 0),
  turn(66.9, 67.2, 1),
  turn(67.2, 68.1, 0),
  turn(68.1, 68.4, 2),
  turn(68.4, 70.6, 1),
  turn(70.6, 70.9, 0),
  turn(70.9, 71.3, 1),
  turn(71.3, 73.2, 2),
];

test("区間を整える: 0.5 秒より短い切れ端は、隣の長いほうの話者にまとめる（離れた短い区間は短い返しとして残す）", () => {
  assert.deepEqual(smoothTurns(FRAGMENTED), [turn(64.8, 68.4, 0), turn(68.4, 71.3, 1), turn(71.3, 73.2, 2)]);
  assert.deepEqual(smoothTurns([turn(1, 5, 0), turn(8, 8.3, 1), turn(11, 14, 0)]), [turn(1, 5, 0), turn(8, 8.3, 1), turn(11, 14, 0)]);
});

test("番号: マイクの側を出てきた順に 1〜、続けてアプリの側（左右で同じ番号は使わない）", () => {
  const { turns, labels } = labelTurns({ mic: [turn(5, 9, 3), turn(0, 4, 1)], app: [turn(2, 6, 0), turn(7, 9, 1)] });
  assert.deepEqual(labels, ["話者 1", "話者 2", "話者 3", "話者 4"]);
  assert.deepEqual(turns.mic.map((t) => t.label), ["話者 1", "話者 2"]);
  assert.deepEqual(turns.app.map((t) => t.label), ["話者 3", "話者 4"]);
});

test("話者の差し込み（細切れの例）: 切れ端に引きずられず、1 秒以上続く替わり目だけで行を分ける", () => {
  const { turns } = labelTurns({ mic: FRAGMENTED });
  // 1 行目は途中に 0.3 秒の別の話者が挟まるが、1 人のまま
  const first = utter([tok(65.0, 66.0, "それでですね、"), tok(66.0, 67.0, "あの件"), tok(67.0, 67.9, "なんですけど")]);
  assert.deepEqual(assignSpeakers(first, turns.mic), [{ startMs: s(65), endMs: s(67.9), text: "それでですね、あの件なんですけど", speaker: "話者 1" }]);
  // 2 行目: 頭の 0.4 秒（話者 1 の残り）は短いので次にまとめ、71.4 秒からの話者 3 が 1.6 秒続くので、そこで分ける
  const second = utter([
    tok(68.0, 68.4, "えっ、"),
    tok(68.5, 68.9, "あれ"),
    tok(69.0, 69.5, "まだ"),
    tok(69.5, 70.2, "決まって"),
    tok(70.2, 70.8, "ないの？"),
    tok(70.8, 71.0, "う"),
    tok(71.0, 71.2, "ん"),
    tok(71.4, 71.9, "来週"),
    tok(71.9, 72.2, "には"),
    tok(72.2, 73.0, "決めないと"),
  ]);
  assert.deepEqual(assignSpeakers(second, turns.mic), [
    { startMs: s(68.0), endMs: s(71.2), text: "えっ、あれまだ決まってないの？うん", speaker: "話者 2" },
    { startMs: s(71.4), endMs: s(73.0), text: "来週には決めないと", speaker: "話者 3" },
  ]);
});

test("話者の差し込み: 別の話者が 1 秒未満なら分けず、重なりのいちばん長い話者を 1 人付ける。重ならなければ話者なし", () => {
  const turns = [
    { startMs: 0, endMs: 3000, label: "話者 1" },
    { startMs: 3000, endMs: 3800, label: "話者 2" },
  ];
  const u = utter([tok(0.5, 1.5, "今日は"), tok(1.5, 2.9, "いい天気"), tok(3.0, 3.7, "ですね")]);
  assert.deepEqual(assignSpeakers(u, turns), [{ startMs: 500, endMs: 3700, text: "今日はいい天気ですね", speaker: "話者 1" }]);
  assert.equal(assignSpeakers(utter([tok(10, 11, "遠く")]), turns)[0].speaker, null);
});

test("話者の差し込み: 句読点だけの語は前の語の話者のまま（終わりの「。」が次の人の区間に 1 秒以上かかっても、それだけの行を作らない）", () => {
  const turns = [
    { startMs: 0, endMs: 3000, label: "話者 1" },
    { startMs: 3000, endMs: 6000, label: "話者 2" },
  ];
  const u = utter([tok(0.5, 1.5, "スマホから"), tok(1.5, 2.8, "話しかけてみます"), tok(2.8, 4.5, "。")]);
  assert.deepEqual(assignSpeakers(u, turns), [{ startMs: 500, endMs: 4500, text: "スマホから話しかけてみます。", speaker: "話者 1" }]);
});

test("renumberByUse はノートに出てくる順に「話者 1」から振り直し、出てこない話者を後ろに回す", () => {
  const first = labelTurns({ mic: [turn(0, 4, 0), turn(5, 9, 1)], app: [turn(0, 9, 0)] });
  const { turns, labels } = renumberByUse(first, ["話者 3", "話者 3"]);
  assert.deepEqual(labels, ["話者 1", "話者 2", "話者 3"]);
  assert.deepEqual(turns.app.map((t) => t.label), ["話者 1"]);
  assert.deepEqual(turns.mic.map((t) => t.label), ["話者 2", "話者 3"]);
});
