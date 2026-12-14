import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import {
  canTalkToRecorder,
  encodeRecorderRequest,
  RECORDER_NOTICE_KINDS,
  RECORDER_AUDIO_FILE,
  RECORDER_PING_MS,
  RECORDER_PROTOCOL_VERSION,
  RECORDER_QUESTION_KINDS,
  RECORDER_SILENCE_MS,
  RECORDER_SOCKET_NAME,
  RECORDER_STATE_FILE,
  RECORDER_STATE_FORMAT,
  RECORDER_STOP_REASONS,
  recorderArgs,
  recorderLineReader,
  type RecorderEvent,
  type RecorderNotice,
  type RecorderQuestion,
  type RecorderSegment,
  type RecorderState,
} from "./recorderProtocol";

const SWIFT_DIR = path.join(process.cwd(), "native/kickoff-recorder");
const swift = readdirSync(SWIFT_DIR)
  .filter((name) => name.endsWith(".swift"))
  .map((name) => readFileSync(path.join(SWIFT_DIR, name), "utf8"))
  .join("\n");
const matches = (pattern: RegExp) => new Set([...swift.matchAll(pattern)].map((m) => m[1]));
/** pattern の 1 つ目の組が拾った Swift の文の中の、辞書のキー（並べ替えたもの） */
const swiftKeys = (pattern: RegExp) => [...(pattern.exec(swift)?.[1] ?? "").matchAll(/"(\w+)": /g)].map((m) => m[1]).sort();

test("録音のコマンドの引数: 録る音・ディスクを見る場所・開発版の印", () => {
  assert.deepEqual(recorderArgs({ dir: "/d/meetingRecordings", id: "12", source: { kind: "none" }, watch: [], dev: false }), ["record", "--dir", "/d/meetingRecordings", "--id", "12", "--source", "none"]);
  assert.deepEqual(recorderArgs({ dir: "/d", id: "3", source: { kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" }, watch: ["/notes", "/hidden"], dev: true }), [
    "record",
    "--dir",
    "/d",
    "--id",
    "3",
    "--source",
    "app:us.zoom.xos",
    "--watch",
    "/notes",
    "--watch",
    "/hidden",
    "--dev",
  ]);
  assert.equal(recorderArgs({ dir: "/d", id: "3", source: { kind: "all" }, watch: [], dev: false })[6], "all");
});

test("届いた切れ端を行に分ける: 行の途中で切れた分はつなぎ、壊れた行・知らない type は捨てる", () => {
  const read = recorderLineReader();
  assert.deepEqual(read('{"type":"alive","elapsed_ms":10'), []);
  assert.deepEqual(read(',"app_running":null,"segments":0}\n{"type":"de'), [{ type: "alive", elapsed_ms: 10, app_running: null, segments: 0 }]);
  assert.deepEqual(read('nied"}\nnot json\n{"type":"future"}\n{"type":"app","running":true}\n'), [{ type: "denied" }, { type: "app", running: true }]);
  assert.deepEqual(read(""), []);
});

test("送る行は 1 行の JSON", () => {
  assert.equal(encodeRecorderRequest({ type: "stop" }), '{"type":"stop"}\n');
  assert.equal(encodeRecorderRequest({ type: "hello", version: 1, role: "core", secret: "s" }), '{"type":"hello","version":1,"role":"core","secret":"s"}\n');
});

test("話せる形のバージョンは、いまの形と 1 つ前まで", () => {
  assert.equal(canTalkToRecorder(RECORDER_PROTOCOL_VERSION), true);
  assert.equal(canTalkToRecorder(RECORDER_PROTOCOL_VERSION + 1), false);
  assert.equal(canTalkToRecorder(0), false);
  assert.equal(canTalkToRecorder(1.5), false);
});

test("バージョンと名前は、録音のコマンド（native/kickoff-recorder）と同じ", () => {
  assert.equal(Number(/let protocolVersion = (\d+)/.exec(swift)?.[1]), RECORDER_PROTOCOL_VERSION);
  assert.equal(Number(/let stateFormat = (\d+)/.exec(swift)?.[1]), RECORDER_STATE_FORMAT);
  // ソケット・状態・まとめた音声のファイルの名前
  for (const name of [RECORDER_SOCKET_NAME, RECORDER_STATE_FILE, RECORDER_AUDIO_FILE]) assert.ok(swift.includes(`"${name}"`), name);
  // 送ってくる type は、どれも読める
  const sent = matches(/"type": "(\w+)"/g);
  const read = recorderLineReader();
  assert.deepEqual(read([...sent].map((type) => JSON.stringify({ type })).join("\n") + "\n").length, sent.size);
  // 受ける type（hello は SocketServer.swift、ほかは Recorder.swift の handle の case）
  const handle = /private func handle\(([\s\S]*?)\n {2}\}/.exec(readFileSync(path.join(SWIFT_DIR, "Recorder.swift"), "utf8"))?.[1] ?? "";
  assert.deepEqual([...handle.matchAll(/case "(\w+)":/g)].map((m) => m[1]).sort(), ["continue", "ping", "status", "stop"]);
  assert.match(swift, /as\? String == "hello"/);
  // 止まった理由・問い・知らせの種類
  assert.deepEqual([...matches(/stop\("(\w+)"/g)].sort(), [...RECORDER_STOP_REASONS].sort());
  assert.deepEqual([...matches(/ask\("(\w+)"/g)].sort(), [...RECORDER_QUESTION_KINDS].sort());
  assert.deepEqual([...matches(/notice\((?:kind: )?"(\w+)"/g)].sort(), [...RECORDER_NOTICE_KINDS].sort());
});

test("状態の欄の名前は、録音のコマンドの状態のファイルと同じ", () => {
  const state: RecorderState = {
    format: 1,
    protocol: 1,
    id: "1",
    pid: 1,
    dir: "/d/1",
    state: "recording",
    started_at: "2026-12-14T00:00:00Z",
    source: { kind: "none" },
    channels: 1,
    sample_rate: 48000,
    elapsed_ms: 0,
    segments: [],
    gaps: [],
    notices: [],
    question: null,
    app_running: null,
    mic: null,
    stop_reason: null,
    audio: null,
    error: null,
    clients: [],
  };
  const block = /func json\(clients: \[String\]\) -> \[String: Any\] \{([\s\S]*?)\n {2}\}/.exec(swift)?.[1] ?? "";
  assert.deepEqual([...block.matchAll(/"(\w+)": /g)].map((m) => m[1]).sort(), Object.keys(state).sort());
});

test("送る形の欄の名前と、相手が送る間・黙ったまま切る長さは、録音のコマンドと同じ", () => {
  // 生存の知らせの間と、黙った相手を切る長さ（Swift の Timings の既定の秒）
  assert.equal(Number(/var heartbeat = ([\d.]+)/.exec(swift)?.[1]) * 1000, RECORDER_PING_MS);
  assert.equal(Number(/var clientSilence = ([\d.]+)/.exec(swift)?.[1]) * 1000, RECORDER_SILENCE_MS);
  const segment: RecorderSegment = { index: 1, file: "seg-0001.caf", start_ms: 0, end_ms: 1, speech: { mic: [], app: null } };
  assert.deepEqual(swiftKeys(/struct SegmentRecord \{[\s\S]*?var json: \[String: Any\] \{([\s\S]*?)\n {2}\}/), [...Object.keys(segment), ...Object.keys(segment.speech)].sort());
  const notice: RecorderNotice = { id: "n1", kind: "disk_low", at_ms: 0, detail: null };
  assert.deepEqual(swiftKeys(/struct NoticeRecord \{[\s\S]*?var json: \[String: Any\] \{([^\n]*)\}/), Object.keys(notice).sort());
  const question: RecorderQuestion = { id: "q1", kind: "idle", asked_ms: 0, stop_ms: 1 };
  assert.deepEqual(swiftKeys(/func questionJson\(_ q: Question\) -> \[String: Any\] \{([\s\S]*?)\n\}/), Object.keys(question).sort());
  const alive: Extract<RecorderEvent, { type: "alive" }> = { type: "alive", elapsed_ms: 0, app_running: null, segments: 0 };
  assert.deepEqual(swiftKeys(/(\["type": "alive"[^\n]*\])/), Object.keys(alive).sort());
  const gap: RecorderState["gaps"][number] = { at_ms: 0, length_ms: 1, cause: "skipped" };
  assert.deepEqual(swiftKeys(/state\.gaps\.append\((\[[^\n]*\])\)/), Object.keys(gap).sort());
});
