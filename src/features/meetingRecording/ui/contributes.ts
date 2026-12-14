// 拡張点への登録（app/renderer/registry.ts が読む）: アプリの設定の節と、節が自分で描く項目・ノートの欄と開いたノートに足すもの・⌘K の操作の行
import { noteAddons } from "@/features/notes/ui";
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { meetingRecordingNoteAddon } from "./notes/noteAddon";
import { startRecordingCommand, stopRecordingCommand } from "./palette/commands";
import { meetingRecordingItems, meetingRecordingSection } from "./settings/appSettings";

export const contributes = [
  settingsSections.item(meetingRecordingSection),
  ...meetingRecordingItems.map((i) => settingsItems.item(i)),
  noteAddons.item(meetingRecordingNoteAddon),
  startRecordingCommand,
  stopRecordingCommand,
];
