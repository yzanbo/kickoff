import assert from "node:assert/strict";
import { test } from "vitest";
import { RECORDER_STATE_FORMAT } from "@shared/meetingRecording/recorderProtocol";
import fs from "node:fs/promises";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { canReadStateFormat, parseRecorderState, unlistedSegments } from "./recorderState";
import { testCaf } from "./testing";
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

test("落ちた録音の書きかけの区切り: 状態に載っていない区切りのファイルを、載っている区切りの後ろに長さの順でつなぎ、全体を話し声とみなす", async () => {
  const folder = tempDir();
  const caf = (seconds: number) => testCaf({ sampleRate: 1000, frames: seconds * 1000, channels: 2, sample: () => 0 });
  await fs.writeFile(path.join(folder, "seg-0001.caf"), caf(42));
  await fs.writeFile(path.join(folder, "seg-0002.caf"), caf(13));
  const listed = [{ index: 1, file: "seg-0001.caf", start_ms: 0, end_ms: 42_000, speech: { mic: [], app: [] } }];
  assert.deepEqual(await unlistedSegments(folder, listed), [
    { index: 2, file: "seg-0002.caf", start_ms: 42_000, end_ms: 55_000, speech: { mic: [[0, 13_000]], app: [[0, 13_000]] } },
  ]);
  assert.deepEqual(await unlistedSegments(path.join(folder, "missing"), []), []);
});
