// 会議の録音の状態（アプリ全体で 1 つ）。設定が変わったとき・whisper のモデルを落とし終えたときに取り直す（録り始められるかが変わるため）
import type { MeetingRecordingStatus } from "@shared/meetingRecording/types";
import { meetingRecordingContract } from "@shared/meetingRecording/contract";
import { client } from "@/foundation/ui/api/client";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";

const meetingRecordingApi = client(meetingRecordingContract);

export const meetingRecordingStatusStore = createStore<MeetingRecordingStatus>({
  load: () => meetingRecordingApi("GET /api/meeting-recording"),
  reloadOn: { settings: true, voice_model: (e) => e.download === null },
});

/** 会議の録音の状態（data は初めて使うときに取る。取れるまで undefined） */
export const useMeetingRecordingStatus = () => useStore(meetingRecordingStatusStore);
