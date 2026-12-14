// meetingRecording がアプリの設定に出す節: 会議の録音（と、節が自分で描く項目）と、ショートカットの一覧の「ほかのアプリの上でも効くキー」の行
import { Disc } from "lucide-react";
import { drawnSettingsItems, type GlobalKeyRowDef, type SettingsSectionDef } from "@/features/settings/ui";
import { MEETING_RECORDING_DRAWN_ITEMS, MEETING_RECORDING_SECTION_NAME } from "@shared/meetingRecording/settingsNames";
import { HotkeyShortcutKeys } from "./HotkeyField";
import { hotkeyText } from "./hotkeyText";
import { MeetingRecordingSettings } from "./MeetingRecordingSettings";

/** 音声入力（110）のすぐ下に置く（どちらも声を文字にする設定なので並べる） */
export const meetingRecordingSection: SettingsSectionDef = { ...MEETING_RECORDING_SECTION_NAME, icon: Disc, order: 115, Component: MeetingRecordingSettings };
export const meetingRecordingItems = drawnSettingsItems(MEETING_RECORDING_DRAWN_ITEMS);

/** ショートカットの一覧の行（値は設定の欄と同じ meeting_recording_hotkey。キーの登録の一覧には入れない: メインが OS に登録するキーなので） */
export const meetingRecordingGlobalKey: GlobalKeyRowDef = {
  id: "meetingRecording.hotkey",
  title: "会議の録音を始める・止める",
  order: 0,
  keyLabels: (settings) => [hotkeyText(settings.meeting_recording_hotkey)],
  defaultKeyLabels: () => [hotkeyText(null)],
  Keys: HotkeyShortcutKeys,
};
