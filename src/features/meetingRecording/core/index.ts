// 会議の録音の機能のコアの入口（ほかの機能はここだけを読む）
import type { MeetingRecordingStatus } from "@shared/meetingRecording/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { VoiceApi } from "@/features/voice/core/index";
import { meetingRecordingRoutes } from "./routes/meetingRecording";

/** 会議の録音が使う下の機能（文字起こしは voice の時刻付きの文字起こしを使う） */
export interface MeetingRecordingDeps {
  voice: VoiceApi;
}

/** ほかの機能・組み立てに出す API */
export interface MeetingRecordingApi {
  /** 会議の録音中か（/api/status の meeting_recording。npm run install-app が入れ替えを断る） */
  recording(): boolean;
}

/** 会議の録音（いまは設定の方法で録り始められるかの確かめだけ。録音・文字起こし・話者分離は順に足す） */
export function createMeetingRecording(k: Kernel, deps: MeetingRecordingDeps): CoreFeature<MeetingRecordingApi> {
  const status = async (): Promise<MeetingRecordingStatus> => {
    const s = k.settings.get();
    const reason = await deps.voice.timedUnreadyReason({ method: s.meeting_recording_method, language: s.meeting_recording_language, model: s.meeting_recording_model });
    return { ready: reason === null, reason };
  };
  // まだ録らないので、いつも録音中でない
  return { name: "meetingRecording", api: { recording: () => false }, routes: [meetingRecordingRoutes({ status })] };
}
