// 会議の録音の店: 状態（アプリ全体で 1 つ）と、ノートごとのそのノートを書いた録音。
// 状態は設定が変わったとき・whisper のモデルを落とし終えたときに取り直し（録り始められるかが変わるため）、録音の様子の知らせで「いまの録音」を直す
import type { MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import type { NoteArea } from "@shared/notes/areas";
import { createStore } from "@/foundation/ui/store/createStore";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore, useStore } from "@/foundation/ui/store/useStore";
import { meetingRecordingApi } from "./api";
import { noteStoreKey, readNoteStoreKey, withNoteRecording, withRecording, type NoteRecordings } from "./statusModel";

export const meetingRecordingStatusStore = createStore<MeetingRecordingStatus>({
  load: () => meetingRecordingApi("GET /api/meeting-recording"),
  reduce: { meeting_recording: (data, e) => withRecording(data, e.recording) },
  reloadOn: { settings: true, voice_model: (e) => e.download === null },
});

/** 会議の録音の状態（data は初めて使うときに取る。取れるまで undefined） */
export const useMeetingRecordingStatus = () => useStore(meetingRecordingStatusStore);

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
