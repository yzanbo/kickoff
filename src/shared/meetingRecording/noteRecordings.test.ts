import assert from "node:assert/strict";
import { test } from "vitest";
import { afterStopWork, leadRecording, noteWaitText } from "./noteRecordings";
import { makeRecordingSummary } from "./testing";
import type { MeetingRecordingState } from "./types";

const rec = (state: MeetingRecordingState, duration_ms: number | null = null, id = 1) => makeRecordingSummary({ id, state, audio_files: [{ name: "a.m4a", duration_ms }] });

test("afterStopWork: 音声の長さが分かっている processing は起こし直し、分からなければ保存の途中。済んだもの・録音中は続きではない", () => {
  assert.deepEqual([rec("processing"), rec("processing", 0), rec("processing", 1000), rec("diarizing", 1000)].map(afterStopWork), ["saving", "retranscribing", "retranscribing", "analyzing"]);
  assert.deepEqual((["recording", "done", "no_speakers", "failed"] as const).map((s) => afterStopWork(rec(s))), [null, null, null, null]);
});

test("leadRecording: 録音中 → 続きの途中 → いちばん新しい", () => {
  const lead = (...list: ReturnType<typeof rec>[]) => leadRecording(list)?.id ?? null;
  assert.equal(lead(rec("done", 1, 3), rec("diarizing", 1, 2), rec("recording", null, 1)), 1);
  assert.equal(lead(rec("done", 1, 3), rec("processing", 1, 2), rec("done", 1, 1)), 2);
  assert.equal(lead(rec("done", 1, 3), rec("no_speakers", 1, 2)), 3);
  assert.equal(lead(), null);
});

test("noteWaitText: 続きの途中が 1 つでもあれば待つ。すべて起こし直しのときだけ、起こし直しの文", () => {
  assert.equal(noteWaitText([rec("recording"), rec("done", 1)]), null);
  assert.equal(noteWaitText([rec("failed"), rec("no_speakers", 1)]), null);
  assert.equal(noteWaitText([rec("recording"), rec("diarizing", 1)]), "話者の分析が終わったら");
  assert.equal(noteWaitText([rec("done", 1), rec("processing")]), "話者の分析が終わったら");
  assert.equal(noteWaitText([rec("processing", 1), rec("diarizing", 1)]), "話者の分析が終わったら");
  assert.equal(noteWaitText([rec("processing", 1), rec("done", 1)]), "文字の起こし直しが終わったら");
});
