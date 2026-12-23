// 会議の録音の店: 状態（アプリ全体で 1 つ）と、ノートごとのそのノートを書いた録音。
// 状態は設定が変わったとき・whisper のモデルを落とし終えたときに取り直し（録り始められるかが変わるため）、録音の様子の知らせで「いまの録音」を直す
import { useSyncExternalStore } from "react";
import { placeKey } from "@shared/meetingRecording/places";
import type { MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import { createKeyedSelector } from "@/foundation/ui/store";
import { createStore } from "@/foundation/ui/store/createStore";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore, useStore, useStoreStatus } from "@/foundation/ui/store/useStore";
import type { NoteRowMark } from "@/features/notes/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { meetingRecordingApi } from "./api";
import { noteStoreKey, placeOfSection, readNoteStoreKey, rowMarksAt, sameRowMarks, withNoteRecording, withRecording, type NoteRecordings } from "./statusModel";

export const meetingRecordingStatusStore = createStore<MeetingRecordingStatus>({
  load: () => meetingRecordingApi("GET /api/meeting-recording"),
  reduce: { meeting_recording: (data, e) => withRecording(data, e.recording) },
  reloadOn: { settings: true, voice_model: (e) => e.download === null },
});

/** 会議の録音の状態（data は初めて使うときに取る。取れるまで undefined） */
export const useMeetingRecordingStatus = () => useStore(meetingRecordingStatusStore);

const rowMarks = createKeyedSelector((place: string, status: MeetingRecordingStatus | undefined, prev: readonly NoteRowMark[] | undefined) => {
  const next = rowMarksAt(place, status);
  return prev && sameRowMarks(prev, next) ? prev : next;
});

/** ノートの欄の一覧に出す行の印（notes の noteAddons の useRowMarks）。録音の様子が届くたびに木を描き直させないよう、印が変わったときだけ別の配列 */
export function useRecordingRowMarks({ projectId, area }: { projectId: number; area: NoteArea }): readonly NoteRowMark[] {
  useStoreStatus(meetingRecordingStatusStore);
  const place = placeKey(placeOfSection(projectId, area, isCommonProjectId(projectId)));
  return useSyncExternalStore(meetingRecordingStatusStore.subscribe, () => rowMarks.get(place, meetingRecordingStatusStore.get().data));
}

/** ノートごとの、そのノートを書いた録音（録音のノートでなければ null）。録音の様子の知らせで同じ録音を入れ替える */
const noteRecordings = createKeyedStore<string, NoteRecordings | null>({
  load: (key) => {
    const note = readNoteStoreKey(key);
    return meetingRecordingApi("GET /api/meeting-recording/of-note", { query: { project_id: note.projectId, area: note.area, path: note.path } }).then((r) =>
      r.recording ? { recording: r.recording, earlier: r.earlier } : null,
    );
  },
  reduce: { meeting_recording: (data, e) => withNoteRecording(data, e.recording) },
  // まだ録音のノートと知らない所（作ったばかり）は、そのパスの録音が届いたら取り直す
  reloadOn: { meeting_recording: (e, key) => readNoteStoreKey(key).path === e.recording.note_path },
});

/** そのノートを書いた録音（いまの録音と、続きを録る前の録音。録音のノートでなければ null。読むまでは undefined） */
export const useNoteRecordings = (projectId: number, area: NoteArea, path: string) => useKeyedStore(noteRecordings, noteStoreKey(projectId, area, path)).data;

/** 届いている、そのノートを書いた録音（まだ読んでいない・録音のノートでなければ null） */
export const knownNoteRecording = (projectId: number, area: NoteArea, path: string): MeetingRecordingSummary | null =>
  noteRecordings.get(noteStoreKey(projectId, area, path)).data?.recording ?? null;
