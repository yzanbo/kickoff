// 会議の録音の状態の直し方・経過・置き場所とノートの欄の行き来・前回の音・ノートの店の鍵（純粋な関数）
import { placeKey } from "@shared/meetingRecording/places";
import { FIRST_RECORDING_SOURCE, type MeetingRecordingPlace, type MeetingRecordingSource, type MeetingRecordingStatus, type MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { readNoteArea, type NoteArea } from "@shared/notes/areas";
import type { NoteRowMark } from "@/features/notes/ui";
import { afterStopWork } from "@shared/meetingRecording/noteRecordings";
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

/** 録音の様子の知らせを状態に当てる: 録っていれば「いまの録音」にし、止まったら外して、続きの間は「続きの途中の録音」に入れる（変わらなければ同じものを返す） */
export function withRecording(status: MeetingRecordingStatus, recording: MeetingRecordingSummary): MeetingRecordingStatus {
  const same = (r: MeetingRecordingSummary) => r.id === recording.id;
  const current = recording.state === "recording" ? recording : status.current && same(status.current) ? null : status.current;
  const working = afterStopWork(recording) !== null;
  if (!working && current === status.current && !status.after_stop.some(same)) return status;
  const others = status.after_stop.filter((r) => !same(r));
  return { ...status, current, after_stop: working ? [...others, recording].sort((a, b) => a.id - b.id) : others };
}

const BUSY_LABELS: Record<NonNullable<ReturnType<typeof afterStopWork>>, string> = {
  saving: "会議の録音を保存しています",
  analyzing: "話者を分析中",
  retranscribing: "文字を起こし直しています",
};

/** ノートの一覧の行の印（place は placeKey。その置き場所の、録っているノートと、止めたあとの続きの途中のノート） */
export function rowMarksAt(place: string, status: MeetingRecordingStatus | undefined): NoteRowMark[] {
  const marks: NoteRowMark[] = [];
  for (const r of status ? [...(status.current ? [status.current] : []), ...status.after_stop] : []) {
    if (placeKey(r.place) !== place) continue;
    const work = afterStopWork(r);
    if (r.state === "recording") marks.push({ path: r.note_path, kind: "live", label: "会議の録音中" });
    else if (work) marks.push({ path: r.note_path, kind: "busy", label: BUSY_LABELS[work] });
  }
  return marks;
}

export const sameRowMarks = (a: readonly NoteRowMark[], b: readonly NoteRowMark[]) =>
  a.length === b.length && a.every((m, i) => m.path === b[i].path && m.kind === b[i].kind && m.label === b[i].label);

/** ノートの欄（プロジェクトと置き場）の置き場所（共通のノートの欄は common、AI に見せないノートは hidden） */
export function placeOfSection(projectId: number, area: NoteArea, common: boolean): MeetingRecordingPlace {
  if (area === "ai_hidden") return { kind: "hidden", project_id: projectId };
  return common ? { kind: "common" } : { kind: "notes", project_id: projectId };
}

/** 録り始める所のノートのプロジェクトと置き場（共通のノートは共通のプロジェクト。commonProjectId が null = 共通のノートを使えないなら null） */
export function noteOfPlace(place: MeetingRecordingPlace, commonProjectId: number | null): { projectId: number; area: NoteArea } | null {
  if (place.kind === "common") return commonProjectId === null ? null : { projectId: commonProjectId, area: "notes" };
  return { projectId: place.project_id, area: place.kind === "hidden" ? "ai_hidden" : "notes" };
}

/** 同じ置き場所か */
export const samePlace = (a: MeetingRecordingPlace | null, b: MeetingRecordingPlace | null): boolean => a !== null && b !== null && placeKey(a) === placeKey(b);

/** ⌘K・キーで録り始める音（前回の音。まだ録ったことがない・設定が届く前は「Mac の音すべて」） */
export const lastSourceOf = (settings: { meeting_recording_last_source: MeetingRecordingSource | null } | null | undefined): MeetingRecordingSource =>
  settings?.meeting_recording_last_source ?? FIRST_RECORDING_SOURCE;

/** 経過（録り始めから now まで。ms） */
export const elapsedOf = (r: MeetingRecordingSummary, now: number) => Math.max(0, now - Date.parse(r.started_at));

/** ノートの店の鍵（読み込みに要る値をそのまま持つ） */
export const noteStoreKey = (projectId: number, area: NoteArea, path: string) => JSON.stringify([projectId, area, path]);

export function readNoteStoreKey(key: string): { projectId: number; area: NoteArea; path: string } {
  const [projectId, area, path] = JSON.parse(key) as [number, string, string];
  return { projectId, area: readNoteArea(area), path };
}
