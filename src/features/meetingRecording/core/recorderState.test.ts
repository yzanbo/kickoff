import assert from "node:assert/strict";
import { test } from "vitest";
import { RECORDER_STATE_FORMAT } from "@shared/meetingRecording/recorderProtocol";
import { canReadStateFormat, parseRecorderState } from "./recorderState";
import { untranscribedOf, type AppendMeta } from "./store";

test("状態のファイル（A67）: 今の形と 1 つ前まで読み、新しい・古い・壊れた中身は読めない（続きを扱えない）とする", () => {
  assert.equal(canReadStateFormat(RECORDER_STATE_FORMAT), true);
  assert.equal(canReadStateFormat(RECORDER_STATE_FORMAT + 1), false);
  assert.equal(canReadStateFormat(RECORDER_STATE_FORMAT - 2), false);
  assert.equal(parseRecorderState(JSON.stringify({ format: RECORDER_STATE_FORMAT, state: "failed", error: "microphone_denied" })).kind, "state");
  assert.equal(parseRecorderState(JSON.stringify({ format: 99, state: "recording" })).kind, "unreadable");
  assert.equal(parseRecorderState("{ 書きかけ").kind, "unreadable");
  assert.equal(parseRecorderState("[]").kind, "unreadable");
});

test("起こせていない区切り: 同じ音声・同じ番号の後の添え物が起こせていれば、起こし直し済みとして数えない", () => {
  const failed = (segment: number, audio = "a.m4a"): AppendMeta => ({
    audio,
    utterances: [],
    dropped: [],
    segment,
    failed: { start_ms: 0, end_ms: 30_000, speech: { mic: [], app: null }, line: "（ここは起こせませんでした 0:00:00〜0:00:30）" },
  });
  const ok = (segment: number): AppendMeta => ({ audio: "a.m4a", utterances: [], dropped: [], segment, failed: null });
  assert.deepEqual(untranscribedOf([failed(1), failed(2), ok(1), failed(3, "b.m4a")]).map((m) => [m.audio, m.segment]), [["a.m4a", 2], ["b.m4a", 3]]);
  // 番号のない古い添え物は数えない
  assert.deepEqual(untranscribedOf([{ audio: "a.m4a", utterances: [], dropped: [] }]), []);
});
