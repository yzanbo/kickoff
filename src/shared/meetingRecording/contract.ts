// 会議の録音の取り決め（ルートは src/features/meetingRecording/core/routes/meetingRecording.ts）。どれも端末には開かない
import { route, type Contract } from "@shared/foundation/contract";
import type { MeetingRecordingStatus } from "./types";

export const meetingRecordingContract = {
  /** 会議の録音の状態（設定の方法・言語・モデルで録り始められるか） */
  "GET /api/meeting-recording": route<never, MeetingRecordingStatus>(),
} as const satisfies Contract;
