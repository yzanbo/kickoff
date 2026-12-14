// 会議の録音の状態の直し方・ノートの欄から録るときの置き場所・ノートの店の鍵（純粋な関数）
import type { MeetingRecordingPlace, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { readNoteArea, type NoteArea } from "@shared/notes/areas";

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
