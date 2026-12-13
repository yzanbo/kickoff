import { meetingRecordingContract } from "@shared/meetingRecording/contract";
import type { MeetingRecordingStatus } from "@shared/meetingRecording/types";
import { implement } from "@/foundation/core/http/implement";

/** 会議の録音: 状態 */
export function meetingRecordingRoutes({ status }: { status: () => Promise<MeetingRecordingStatus> }) {
  return implement(meetingRecordingContract, {
    context: {},
    "GET /api/meeting-recording": { run: () => status() },
  });
}
