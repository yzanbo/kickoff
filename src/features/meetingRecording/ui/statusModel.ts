// 会議の録音の状態の直し方・ノートの欄から録るときの置き場所・ノートの店の鍵（純粋な関数）
import type { MeetingRecordingPlace, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { readNoteArea, type NoteArea } from "@shared/notes/areas";
import { audioPathFor } from "@shared/meetingRecording/transcript";

/** そのノートを書いた録音（いまの録音と、「続きを録る」の前の録音を古い順に） */
export interface NoteRecordings {
  recording: MeetingRecordingSummary;
  earlier: MeetingRecordingSummary[];
}

/** 録音の様子の知らせを、そのノートの録音に当てる（同じ録音を入れ替える） */
export function withNoteRecording(data: NoteRecordings | null, r: MeetingRecordingSummary): NoteRecordings | null {
  if (!data) return data;
  if (data.recording.id === r.id) return { ...data, recording: r };
  return data.earlier.some((e) => e.id === r.id) ? { ...data, earlier: data.earlier.map((e) => (e.id === r.id ? r : e)) } : data;
}

/** そのノートの録音を古い順に */
export const allRecordings = (data: NoteRecordings): MeetingRecordingSummary[] => [...data.earlier, data.recording];

/**
 * 鳴らし終えた音声の次に鳴らす音声（置き場のフォルダからのパス。1 本目の終わりで「-続き2.m4a」へ続ける。続きがなければ null）。
 * まだまとめていない音声（長さが分からない）へは続けない
 */
export function nextAudioOf(data: NoteRecordings | null | undefined, audio: string): string | null {
  if (!data) return null;
  const files = allRecordings(data).flatMap((r) => r.audio_files.map((f) => ({ path: audioPathFor(r.note_path, f.name), ready: f.duration_ms !== null })));
  const index = files.findIndex((f) => f.path === audio);
  const next = index < 0 ? undefined : files[index + 1];
  return next?.ready ? next.path : null;
}

/** 録音の様子の知らせを状態に当てる: 録っていれば「いまの録音」にし、いまの録音が止まったら外す */
export function withRecording(status: MeetingRecordingStatus, recording: MeetingRecordingSummary): MeetingRecordingStatus {
  if (recording.state === "recording") return { ...status, current: recording };
  return status.current?.id === recording.id ? { ...status, current: null } : status;
}

/** ノートの欄（プロジェクトと置き場）の置き場所（共通のノートの欄は common、AI に見せないノートは hidden） */
export function placeOfSection(projectId: number, area: NoteArea, common: boolean): MeetingRecordingPlace {
  if (area === "ai_hidden") return { kind: "hidden", project_id: projectId };
  return common ? { kind: "common" } : { kind: "notes", project_id: projectId };
}

/** 同じ置き場所か */
export const samePlace = (a: MeetingRecordingPlace | null, b: MeetingRecordingPlace | null): boolean =>
  a !== null && b !== null && a.kind === b.kind && (a.kind === "common" || (b.kind !== "common" && a.project_id === b.project_id));

/** ノートの店の鍵（読み込みに要る値をそのまま持つ） */
export const noteStoreKey = (projectId: number, area: NoteArea, path: string) => JSON.stringify([projectId, area, path]);

export function readNoteStoreKey(key: string): { projectId: number; area: NoteArea; path: string } {
  const [projectId, area, path] = JSON.parse(key) as [number, string, string];
  return { projectId, area: readNoteArea(area), path };
}
