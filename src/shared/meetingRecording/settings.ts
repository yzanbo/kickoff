// 会議の録音の設定（コアの設定に置く: メニューバー・ほかのアプリの上でも効くキーから始めるときは、ウィンドウがなくても読むため）
import { setting, type SettingTable } from "@shared/foundation/contract/settings";
import type { MeetingRecordingLanguage, MeetingRecordingMethod, MeetingRecordingPlace, MeetingRecordingSource } from "./types";

export const meetingRecordingSettings = {
  /** 文字起こしの方法（チャット欄の音声入力の方法とは別に選ぶ。既定は正確さで選んだ この Mac の Whisper） */
  meeting_recording_method: setting<MeetingRecordingMethod>({ default: "local" }),
  /** 話す言語（MEETING_RECORDING_LANGUAGES。「自動」はない） */
  meeting_recording_language: setting<MeetingRecordingLanguage>({ default: "ja" }),
  /** この Mac の Whisper のモデルの id（@shared/voice/models の WHISPER_MODELS。モデルのファイルは音声入力と同じ置き場所を使う） */
  meeting_recording_model: setting({ default: "large-v3-turbo-q5_0" }),
  /** 前回の置き場所（null は、まだ録ったことがない） */
  meeting_recording_last_place: setting<MeetingRecordingPlace | null>({ default: null }),
  /** 前回の録る音（null は、まだ録ったことがない） */
  meeting_recording_last_source: setting<MeetingRecordingSource | null>({ default: null }),
  /** 会議の録音を始める・止める、ほかのアプリの上でも効くキー（Electron の accelerator の形。null は既定のキー。既定は開発版と製品版で別） */
  meeting_recording_hotkey: setting<string | null>({ default: null }),
} as const satisfies SettingTable;
