import assert from "node:assert/strict";
import { test } from "vitest";
import type { RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { clockText, elapsedOf, recorderAlive, recorderQuitAction, recordingQuitQuestion, sessionAfter, spawnErrorText, type RecorderSession } from "./recorderModel";

const state = (over: Partial<RecorderState> = {}): RecorderState => ({
  format: 1,
  protocol: 1,
  id: "r1",
  pid: 4321,
  dir: "/d/meetingRecordings/r1",
  state: "recording",
  started_at: "2026-12-14T00:00:00Z",
  source: { kind: "none" },
  channels: 1,
  sample_rate: 48000,
  elapsed_ms: 5000,
  segments: [],
  gaps: [],
  notices: [],
  question: null,
  app_running: null,
  mic: "MacBook Pro のマイク",
  stop_reason: null,
  audio: null,
  error: null,
  clients: ["main"],
  ...over,
});

const recording: RecorderSession = { id: "r1", pid: 4321, phase: "recording", elapsedMs: 5000, elapsedAt: 1000, question: null, notices: [] };

test("様子: 状態が丸ごと届けば入れ替え、止まった・始められなかったら null", () => {
  assert.deepEqual(sessionAfter(null, { type: "welcome", version: 1, state: state() }, 1000), recording);
  assert.equal(sessionAfter(recording, { type: "state", state: state({ state: "failed" }) }, 2000), null);
  assert.equal(sessionAfter(recording, { type: "stopped", state: state({ state: "stopped" }) }, 2000), null);
  // 様子を知らないうちに届いた知らせでは作らない
  assert.equal(sessionAfter(null, { type: "alive", elapsed_ms: 1, app_running: null, segments: 0 }, 2000), null);
});

test("様子: 経過は受けた時刻から足して描き、問いは同じ id の取り下げで消し、知らせは足していき、止め始めたら経過を止める", () => {
  const alive = sessionAfter(recording, { type: "alive", elapsed_ms: 20_000, app_running: true, segments: 1 }, 21_000);
  assert.deepEqual(alive, { ...recording, elapsedMs: 20_000, elapsedAt: 21_000 });
  assert.equal(elapsedOf(alive!, 23_500), 22_500);
  const question = { id: "q1", kind: "idle", asked_ms: 600_000, stop_ms: 900_000 };
  const asked = sessionAfter(alive, { type: "question", question }, 22_000)!;
  assert.equal(sessionAfter(asked, { type: "question_cleared", id: "q0", answer: null }, 22_000), asked);
  assert.equal(sessionAfter(asked, { type: "question_cleared", id: "q1", answer: "continue" }, 22_000)?.question, null);
  // 知らせは出た順に足す（メニューバーが新しいほうから出す）
  const notice = { id: "n1", kind: "disk_low", at_ms: 30_000, detail: "20" };
  assert.deepEqual(sessionAfter(asked, { type: "notice", notice }, 23_000)?.notices, [notice]);
  // 取り下げた知らせは、状態が丸ごと届いて消える（経過も受けた時刻から数え直す）
  const noticed = sessionAfter(asked, { type: "notice", notice }, 23_000);
  const withdrawn = sessionAfter(noticed, { type: "state", state: state({ notices: [], elapsed_ms: 23_000 }) }, 24_000);
  assert.deepEqual([withdrawn?.notices, withdrawn?.elapsedMs, withdrawn?.elapsedAt], [[], 23_000, 24_000]);
  const finishing = sessionAfter(alive, { type: "finishing", reason: "user" }, 25_000)!;
  assert.deepEqual(finishing, { ...alive, phase: "finishing", elapsedMs: 24_000, elapsedAt: 25_000 });
  assert.equal(elapsedOf(finishing, 99_000), 24_000);
});

test("つながっている: 最後に何か届いてから 30 秒の間だけ（固まった相手を、つながっていると見なさない）", () => {
  assert.equal(recorderAlive(null, 0), false);
  assert.equal(recorderAlive(1000, 30_999), true);
  assert.equal(recorderAlive(1000, 31_000), false);
});

test("時計の文字: 1 時間を超えたら時も出す", () => {
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(65_900), "1:05");
  assert.equal(clockText(3_723_000), "1:02:03");
});

test("終わり方ごとの扱い: Kickoff が終わるときはどの終わり方でも止める（Mac の終了だけはまとめずに止める）", () => {
  assert.equal(recorderQuitAction("user", recording), "stop");
  assert.equal(recorderQuitAction("system", recording), "terminate");
  assert.equal(recorderQuitAction("update", recording), "stop");
  assert.equal(recorderQuitAction("signal", recording), "stop");
  // 止めてまとめている最中は、どの終わり方でも切り離すだけ（録音のコマンドが書き終えて自分で終わる）
  for (const reason of ["user", "system", "update", "signal"] as const) {
    assert.equal(recorderQuitAction(reason, { ...recording, phase: "finishing" }), "detach");
    assert.equal(recorderQuitAction(reason, null), "none");
  }
});

test("⌘Q で聞く文: 経過を出し、ボタンは「会議の録音を止めて終了」", () => {
  assert.deepEqual(recordingQuitQuestion(754_000), {
    message: "会議の録音中です（12:34）",
    detail: "終了すると会議の録音を止めて保存します。文字起こしの残りは、次に起動したときに続けます。",
    quitLabel: "会議の録音を止めて終了",
  });
});

test("始められなかった理由の文: マイクの許可と二重の起動は言葉で、ほかは理由の名前を添える", () => {
  assert.match(spawnErrorText("microphone_denied"), /マイクの許可がありません/);
  assert.equal(spawnErrorText("already_running"), "会議の録音はもう動いています");
  assert.equal(spawnErrorText("start_failed: x"), "会議の録音を始められませんでした（start_failed: x）");
});
