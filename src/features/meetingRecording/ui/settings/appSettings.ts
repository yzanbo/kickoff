// meetingRecording がアプリの設定に出す節: 会議の録音（と、節が自分で描く項目）
import { Disc } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { MEETING_RECORDING_DRAWN_ITEMS, MEETING_RECORDING_SECTION_NAME } from "@shared/meetingRecording/settingsNames";
import { MeetingRecordingSettings } from "./MeetingRecordingSettings";

/** 音声入力（110）のすぐ下に置く（どちらも声を文字にする設定なので並べる） */
export const meetingRecordingSection: SettingsSectionDef = { ...MEETING_RECORDING_SECTION_NAME, icon: Disc, order: 115, Component: MeetingRecordingSettings };
export const meetingRecordingItems = drawnSettingsItems(MEETING_RECORDING_DRAWN_ITEMS);
