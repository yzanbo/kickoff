// 拡張点への登録（app/renderer/registry.ts が読む）: アプリの設定の節と、節が自分で描く項目・ショートカットの一覧のキーの行・ノートの欄と開いたノートに足すもの・⌘K の操作の行
import { recordingPathNaming } from "@shared/meetingRecording/pathNames";
import { pathNames } from "@/foundation/ui/pathNames";
import { noteAddons } from "@/features/notes/ui";
import { globalKeyRows, settingsItems, settingsSections } from "@/features/settings/ui";
import { meetingRecordingNoteAddon } from "./notes/noteAddon";
import { startRecordingCommand, stopRecordingCommand } from "./palette/commands";
import { meetingRecordingGlobalKey, meetingRecordingItems, meetingRecordingSection } from "./settings/appSettings";

export const contributes = [
  settingsSections.item(meetingRecordingSection),
  ...meetingRecordingItems.map((i) => settingsItems.item(i)),
  globalKeyRows.item(meetingRecordingGlobalKey),
  noteAddons.item(meetingRecordingNoteAddon),
  pathNames.item(recordingPathNaming),
  startRecordingCommand,
  stopRecordingCommand,
];
