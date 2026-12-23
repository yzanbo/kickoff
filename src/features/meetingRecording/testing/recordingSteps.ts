// 会議の録音の API のテストの手順（録り始めてつなぐ・区切りを送る・止めて音声を置き終えるのを待つ・ノートと録音を読む）。
// 録音のコマンドは偽物（meetingRecordingFake）で、方法は準備の要らない macOS の音声認識
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MEETING_RECORDING_DATA_FOLDER, type MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { type setup, until } from "@/app/core/testing/testServer";
import { testCaf, testRecorderState } from "@/features/meetingRecording/core/testing";

export type Setup = ReturnType<typeof setup>;

/** 録り始めて、録音のコマンドとつながった様子にする（方法は準備の要らない macOS の音声認識。place を省けばテストのプロジェクトのノート） */
export async function startRecording(s: Setup, state: Partial<RecorderState> = {}, place: MeetingRecordingPlace = { kind: "notes", project_id: s.project.id }) {
  await s.call("PUT", "/api/settings", { meeting_recording_method: "macos" });
  const res = await s.api("POST /api/meeting-recording/start", { body: { place, source: { kind: "all" } } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const id = s.meetingRecordingFake.spawned.at(-1)!.id;
  const dir = path.join(s.k.paths.dataDir, MEETING_RECORDING_DATA_FOLDER, id);
  fs.mkdirSync(dir, { recursive: true });
  s.meetingRecordingFake.emit({ type: "welcome", version: 1, state: testRecorderState({ id, dir, ...state }) });
  return { recording: res.body, id, dir };
}

/** 区切りのファイル（30 秒・左右。readable が false なら書かない = 起こせない）と知らせ */
export function emitSegment(s: Setup, at: { id: string; dir: string }, index: number, readable = true) {
  const file = `seg-${String(index).padStart(4, "0")}.caf`;
  if (readable) fs.writeFileSync(path.join(at.dir, file), testCaf({ sampleRate: 1000, frames: 30_000, channels: 2, sample: () => 0 }));
  const segment = { index, file, start_ms: (index - 1) * 30_000, end_ms: index * 30_000, speech: { mic: [[0, 1200]] as [number, number][], app: [] as [number, number][] } };
  s.meetingRecordingFake.emit({ type: "segment", segment });
  return segment;
}

export const readNote = async (s: Setup, notePath: string): Promise<string> =>
  (await s.api("GET /api/projects/:projectId/note", { params: { projectId: s.project.id }, query: { path: notePath } })).body.content;
export const getRecording = async (s: Setup, id: number) => (await s.api("GET /api/meeting-recordings/:recordingId", { params: { recordingId: id } })).body;
export const ofNote = async (s: Setup, notePath: string) =>
  (await s.api("GET /api/meeting-recording/of-note", { query: { project_id: s.project.id, area: "notes", path: notePath } })).body.recording;

/** 止めて、音声をノートの隣に置き終えるまで待つ（区切りの置き場にまとめた音声を置く） */
export async function stopWith(s: Setup, at: { id: string; dir: string; recordingId: number }, reason: RecorderState["stop_reason"], elapsedMs = 30_000) {
  fs.writeFileSync(path.join(at.dir, "audio.m4a"), "m4a");
  s.meetingRecordingFake.emit({ type: "stopped", state: testRecorderState({ id: at.id, dir: at.dir, state: "stopped", stop_reason: reason, audio: "audio.m4a", elapsed_ms: elapsedMs }) });
  await until(async () => ["done", "no_speakers"].includes((await getRecording(s, at.recordingId)).state));
}
