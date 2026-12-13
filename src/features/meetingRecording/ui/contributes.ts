// 拡張点への登録（app/renderer/registry.ts が読む）: アプリの設定の節と、節が自分で描く項目
import { settingsItems, settingsSections } from "@/features/settings/ui";
import { meetingRecordingItems, meetingRecordingSection } from "./settings/appSettings";

export const contributes = [settingsSections.item(meetingRecordingSection), ...meetingRecordingItems.map((i) => settingsItems.item(i))];
