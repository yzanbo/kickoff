// API のテスト: 止めたあとの続きの途中でコアが作り直されたとき（起動の resume）。残りの区切りを起こしてから、音声を置いて分析へ進む
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { RecorderSegment, RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { setup, until } from "@/app/core/testing/testServer";
import { emitSegment, getRecording, readNote, startRecording, stopWith, type Setup } from "@/features/meetingRecording/testing/recordingSteps";
import { testRecorderState } from "./testing";

/** 2 つの区切りのうち 1 つ目だけを起こし、止めて「保存しています」になったところで終わった様子を作る（state は録音のコマンドが残した状態） */
async function stoppedWhileSaving(s: Setup, state: Partial<RecorderState>, listed: (all: RecorderSegment[]) => RecorderSegment[] = (all) => all) {
  const at = await startRecording(s);
  const first = emitSegment(s, at, 1);
  await until(async () => (await readNote(s, at.recording.note_path)).includes("時刻付きの文"));
  const second = { ...first, index: 2, file: "seg-0002.caf", start_ms: 30_000, end_ms: 60_000 };
  fs.copyFileSync(path.join(at.dir, first.file), path.join(at.dir, second.file));
  fs.writeFileSync(path.join(at.dir, "audio.m4a"), "m4a");
  fs.writeFileSync(path.join(at.dir, "recorder.json"), JSON.stringify(testRecorderState({ id: at.id, dir: at.dir, elapsed_ms: 60_000, ...state, segments: listed([first, second]) })));
  s.k.db.prepare("UPDATE meeting_recordings SET state = 'processing' WHERE id = ?").run(at.recording.id);
  return { ...at, recordingId: at.recording.id, note: at.recording.note_path };
}

const linesOf = async (s: Setup, note: string) => (await readNote(s, note)).split("時刻付きの文").length - 1;

test("保存の途中で終わった録音: 起動したら残りの区切りだけを起こしてから、音声を置いて分析する（起こし終えた区切りは二度書かない）", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await stoppedWhileSaving(s, { state: "stopped", stop_reason: "user", audio: "audio.m4a" });
  s.startFeature("meetingRecording");
  await until(async () => (await getRecording(s, at.recordingId)).state === "done");
  assert.equal(await linesOf(s, at.note), 2);
  assert.equal(fs.existsSync(at.dir), false);
});

test("録っている途中で落ちて保存の途中で終わった録音: 状態に載っていない書きかけの区切りも起こす", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await stoppedWhileSaving(s, { state: "recording" }, (all) => all.slice(0, 1));
  s.startFeature("meetingRecording");
  await until(async () => (await getRecording(s, at.recordingId)).state === "done");
  assert.equal(await linesOf(s, at.note), 2);
});

test("音声を置いたあとの片付けに失敗しても、分析は続ける。残った区切りは、次に起動して続きを流すときに消す", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await startRecording(s);
  // 消せないもの（書き込めないフォルダの中のファイル）を置いて、片付けを失敗させる
  const locked = path.join(at.dir, "locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, "a"), "a");
  fs.chmodSync(locked, 0o500);
  onTestFinished(() => {
    if (fs.existsSync(locked)) fs.chmodSync(locked, 0o700);
  });
  const recordingId = at.recording.id;
  await stopWith(s, { ...at, recordingId }, null);
  const done = await getRecording(s, recordingId);
  assert.deepEqual([done.state, done.error, done.audio_files[0].duration_ms], ["done", null, 30_000]);
  assert.ok(fs.existsSync(locked));
  fs.chmodSync(locked, 0o700);
  s.k.db.prepare("UPDATE meeting_recordings SET state = 'diarizing' WHERE id = ?").run(recordingId);
  s.startFeature("meetingRecording");
  await until(async () => (await getRecording(s, recordingId)).state === "done");
  assert.equal(fs.existsSync(at.dir), false);
});

test("ノートの隣に音声があっても、まとめた音声が置き場に残っていれば消さない（写している途中で終わったのかもしれない）", async () => {
  const s = setup({ features: ["meetingRecording", "settings"] });
  const at = await startRecording(s);
  const recordingId = at.recording.id;
  await stopWith(s, { ...at, recordingId }, null);
  fs.mkdirSync(at.dir);
  fs.writeFileSync(path.join(at.dir, "audio.m4a"), "完全な音声");
  s.k.db.prepare("UPDATE meeting_recordings SET state = 'processing' WHERE id = ?").run(recordingId);
  s.startFeature("meetingRecording");
  await until(async () => (await getRecording(s, recordingId)).state === "done");
  assert.equal(fs.readFileSync(path.join(at.dir, "audio.m4a"), "utf8"), "完全な音声");
});
