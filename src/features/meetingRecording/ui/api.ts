// 会議の録音の画面の API の呼び手（取り決めは @shared/meetingRecording/contract）
import { meetingRecordingContract } from "@shared/meetingRecording/contract";
import { client } from "@/foundation/ui/api/client";

export const meetingRecordingApi = client(meetingRecordingContract);
