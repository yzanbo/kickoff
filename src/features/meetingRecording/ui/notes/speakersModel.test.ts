import assert from "node:assert/strict";
import { test } from "vitest";
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { initialNames, namesToSave, readCount, recordingHeading, sampleOf } from "./speakersModel";

const recording: MeetingRecordingSummary = {
  id: 1,
  place: { kind: "notes", project_id: 1 },
  note_path: "録音/2026-12-13 10-00.md",
  state: "done",
  source: { kind: "all" },
  audio_files: [{ name: "2026-12-13 10-00.m4a", duration_ms: 60_000 }],
  speakers: { labels: ["話者 1", "話者 2"], names: { "話者 1": "山田" }, samples: { "話者 1": 1500 }, counts: { mic: null, app: null } },
  stop_reason: null,
  error: null,
  question: null,
  notices: [],
  untranscribed: 0,
  started_at: "2026-12-13T01:00:00.000Z",
  ended_at: "2026-12-13T01:01:00.000Z",
};

test("initialNames・namesToSave: 付けた名前を欄に入れ、送るときは前後の空白を落とす", () => {
  assert.deepEqual(initialNames(recording), { "話者 1": "山田", "話者 2": "" });
  assert.deepEqual(namesToSave(["話者 1", "話者 2"], { "話者 1": " 山田 ", "話者 2": "" }), { "話者 1": "山田", "話者 2": "" });
});

test("readCount: 空は任せる・1〜20 の整数だけを受ける", () => {
  assert.equal(readCount(""), null);
  assert.equal(readCount(" 5 "), 5);
  assert.equal(readCount("0"), "invalid");
  assert.equal(readCount("21"), "invalid");
  assert.equal(readCount("2.5"), "invalid");
});

test("sampleOf: 1 本目の音声のノートの隣のパスと時刻（見本のない話者は null）", () => {
  assert.deepEqual(sampleOf(recording, "話者 1"), { audio: "録音/2026-12-13 10-00.m4a", ms: 1500 });
  assert.equal(sampleOf(recording, "話者 2"), null);
});

test("recordingHeading: 録音が分かれたノートの見出しは、音声の名前（-続き2）と同じ数え方", () => {
  assert.deepEqual([0, 1, 2].map(recordingHeading), ["はじめの録音", "続き 2", "続き 3"]);
});
