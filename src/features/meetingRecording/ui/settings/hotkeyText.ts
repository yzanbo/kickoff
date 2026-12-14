// 会議の録音を始める・止めるキーの表示（設定の欄・ショートカットの一覧の行・⌘K の行で同じ）
import { hotkeyLabel, meetingRecordingHotkeyOf } from "@shared/meetingRecording/hotkey";

/** いまのキーの表示（value は設定の meeting_recording_hotkey。null = 既定のキーで、既定は開発版と製品版で別） */
export const hotkeyText = (value: string | null): string => hotkeyLabel(meetingRecordingHotkeyOf(value, import.meta.env.DEV));
