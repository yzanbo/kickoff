import assert from "node:assert/strict";
import { test } from "vitest";
import { applyNoteOp, applyNoteOps, type MeetingNoteOp } from "./noteOps";
import { formatTimedLine, lineKey, parseTimedLine, recordingNoteTemplate, relinkAudio, restartedLine, untranscribedLine } from "./transcript";

const AUDIO = "2026-12-13 10-00.m4a";
const line = (ms: number, text: string, speaker: string | null = null) => formatTimedLine({ audio: AUDIO, fileMs: ms, clockMs: ms, speaker, text });

test("時刻付きの行: 空白・かっこは符号にし、日本語はそのまま。読むと同じ音声と秒の鍵になる", () => {
  const l = formatTimedLine({ audio: "会議 (1)-続き2.m4a", fileMs: 750_420, clockMs: 3_750_420, speaker: "話者 1", text: "はい" });
  assert.equal(l, "[1:02:30](会議%20%281%29-続き2.m4a#t=750.42) 話者 1: はい");
  const p = parseTimedLine(l);
  assert.deepEqual(p, { key: lineKey("会議 (1)-続き2.m4a", 750_420), audio: "会議 (1)-続き2.m4a", fileMs: 750_420, rest: "話者 1: はい" });
  assert.equal(parseTimedLine("ふつうの行"), null);
});

test("後に足す: 文字起こしの所の最後の時刻付きの行のすぐ後に足し、利用者が末尾に書いた文はその下に残る", () => {
  let text = recordingNoteTemplate("会議の録音 2026-12-13 10:00");
  text = applyNoteOp(text, { kind: "append", segment: 1, lines: [line(1000, "おはようございます"), line(4000, "始めます")] });
  assert.equal(text, `# 会議の録音 2026-12-13 10:00\n\n## まとめ\n\n## 文字起こし\n\n${line(1000, "おはようございます")}\n${line(4000, "始めます")}\n`);
  text += "\n利用者のメモ\n";
  text = applyNoteOp(text, { kind: "append", segment: 2, lines: [line(31_000, "次の区切り")] });
  assert.match(text, /始めます.*\n\[0:00:31\].*次の区切り\n\n利用者のメモ\n$/s);
});

test("後に足す: 繰り返しても二重にならない（同じ鍵の行は、利用者が文を直していても足さない）", () => {
  const op: MeetingNoteOp = { kind: "append", segment: 1, lines: [line(1000, "おはようございます"), untranscribedLine(5000, 9000)] };
  const once = applyNoteOp(recordingNoteTemplate("題"), op);
  assert.equal(applyNoteOp(once, op), once);
  const edited = once.replace("おはようございます", "おはようございます（直した）");
  assert.equal(applyNoteOp(edited, op), edited);
});

test("後に足す: 録り直した所の行（録音のコマンドが落ちたあと）も文字起こしの行として数え、続きの行はその後ろに足す", () => {
  const restarted = restartedLine(30_000, 4_400);
  assert.equal(restarted, "（会議の録音のコマンドが止まったので、続きを録り直しました。0:00:30 のあと約 4 秒は録れていません）");
  const base = `${recordingNoteTemplate("会議")}${line(0, "前の文")}\n${restarted}\n\n利用者のメモ\n`;
  const next = formatTimedLine({ audio: "2026-12-13 10-00-続き2.m4a", fileMs: 0, clockMs: 30_000, speaker: null, text: "続きの文" });
  assert.equal(applyNoteOp(base, { kind: "append", segment: 1, lines: [next] }), `${recordingNoteTemplate("会議")}${line(0, "前の文")}\n${restarted}\n${next}\n\n利用者のメモ\n`);
});

test("後に足す: 文字起こしの見出しを消されていたら、末尾に見出しを足してから足す", () => {
  const text = applyNoteOp("# 題\n\nメモだけ\n", { kind: "append", segment: 1, lines: [line(1000, "文")] });
  assert.equal(text, `# 題\n\nメモだけ\n\n## 文字起こし\n\n${line(1000, "文")}`);
});

test("話者の差し込み: 鍵の行の頭に名前を入れ、繰り返しても同じ。時刻ごと消した行には付かない・直した文は残る", () => {
  const base = applyNoteOp(recordingNoteTemplate("題"), { kind: "append", segment: 1, lines: [line(1000, "おはよう"), line(4000, "始めます")] });
  const edited = base.replace("始めます", "始めましょう");
  const op: MeetingNoteOp = {
    kind: "speaker",
    entries: [
      { key: lineKey(AUDIO, 1000), speaker: "話者 1", previous: null },
      { key: lineKey(AUDIO, 4000), speaker: "話者 2", previous: null },
      { key: lineKey(AUDIO, 9000), speaker: "話者 1", previous: null },
    ],
  };
  const once = applyNoteOp(edited, op);
  assert.ok(once.includes(line(1000, "おはよう", "話者 1")));
  assert.ok(once.includes(line(4000, "始めましょう", "話者 2")));
  assert.equal(applyNoteOp(once, op), once);
  // 分け直し: 前に付けた話者だけを置き換える（人が手で付けた別の名前は触らない）
  const redo = applyNoteOp(once.replace("話者 2: 始めましょう", "田中: 始めましょう"), {
    kind: "speaker",
    entries: [
      { key: lineKey(AUDIO, 1000), speaker: "話者 3", previous: "話者 1" },
      { key: lineKey(AUDIO, 4000), speaker: "話者 1", previous: "話者 2" },
    ],
  });
  assert.ok(redo.includes(line(1000, "おはよう", "話者 3")));
  assert.ok(redo.includes(line(4000, "始めましょう", "田中")));
});

test("名前を付ける: その録音の音声の行の「話者 1: 」だけを置き換える", () => {
  const other = formatTimedLine({ audio: "別.m4a", fileMs: 1000, clockMs: 1000, speaker: "話者 1", text: "別の録音" });
  const text = `${line(1000, "はい", "話者 1")}\n${line(2000, "いいえ", "話者 2")}\n${other}\n話者 1: 時刻のない行`;
  const op: MeetingNoteOp = { kind: "rename", audio: [AUDIO], from: "話者 1", to: "佐藤" };
  const once = applyNoteOp(text, op);
  assert.equal(once, `${line(1000, "はい", "佐藤")}\n${line(2000, "いいえ", "話者 2")}\n${other}\n話者 1: 時刻のない行`);
  assert.equal(applyNoteOp(once, op), once);
});

test("置き換え: 元の行が続けてそのままあるときだけ置き換え、繰り返しても同じ。直された行は置き換えない", () => {
  const before = [line(68_000, "それはどうかな いやいいと思う", "話者 1")];
  const after = [line(68_000, "それはどうかな", "話者 1"), line(70_100, "いやいいと思う", "話者 2")];
  const text = applyNoteOp(recordingNoteTemplate("題"), { kind: "append", segment: 1, lines: before });
  const op: MeetingNoteOp = { kind: "replace", expect: before, lines: after };
  const once = applyNoteOp(text, op);
  assert.ok(once.includes(after.join("\n")));
  assert.equal(applyNoteOp(once, op), once);
  const edited = text.replace("どうかな", "どうかなあ");
  assert.equal(applyNoteOp(edited, op), edited);
});

test("重ね方: 利用者の書きかけ（まとめ・直した文）に、まだ見ていない操作を順に当てても、利用者の文は残る", () => {
  const ops: MeetingNoteOp[] = [
    { kind: "created" },
    { kind: "append", segment: 1, lines: [line(1000, "おはよう"), line(4000, "始めます")] },
    { kind: "append", segment: 2, lines: [line(31_000, "議題は 2 つ")] },
    { kind: "speaker", entries: [{ key: lineKey(AUDIO, 1000), speaker: "話者 1", previous: null }, { key: lineKey(AUDIO, 31_000), speaker: "話者 2", previous: null }] },
  ];
  // 利用者は 2 つ目の操作のあとの文を開き、まとめを書いて 1 行目を直した
  const seen = applyNoteOps(recordingNoteTemplate("題"), ops.slice(0, 2));
  const draft = seen.replace("## まとめ\n", "## まとめ\n\n- 決まったこと\n").replace("おはよう", "おはようございます");
  const merged = applyNoteOps(draft, ops.slice(2));
  assert.ok(merged.includes("- 決まったこと"));
  assert.ok(merged.includes(line(1000, "おはようございます", "話者 1")));
  assert.ok(merged.includes(line(31_000, "議題は 2 つ", "話者 2")));
  // 当て済みの操作を含めて全部を当て直しても同じ（二重にならない）
  assert.equal(applyNoteOps(merged, ops), merged);
});

test("relinkAudio: 本文の時刻のリンクの音声だけを付け替える（符号にした空白も。ほかの文・ほかの音声は触らない）", () => {
  const text = "# 会議\n[0:00:01](a%20b.m4a#t=1) 山田: a b.m4a の話\n[0:00:02](c.m4a#t=2) 文\n";
  assert.equal(relinkAudio(text, "a b.m4a", "定例.m4a"), "# 会議\n[0:00:01](定例.m4a#t=1) 山田: a b.m4a の話\n[0:00:02](c.m4a#t=2) 文\n");
});
