// 設定で見せた節と項目を ⌘K の「最近開いたもの」に載せる（設定の画面は palette より下の機能なので、見せたことを settingsWatchers で受けて projects が知らせる）
import { recordOpened } from "@/features/palette/ui";
import type { SettingsWatcher } from "@/features/settings/ui";
import { settingsItemRecentRef, settingsSectionRecentRef } from "./recentRefs";

/** アプリの設定・プロジェクトの設定で節を見せたとき（⌘K・AI のツールが項目を指して開いたときは、その項目） */
export const settingsRecentWatcher: SettingsWatcher = {
  id: "palette.recents",
  shown: ({ section, item, projectId }) => recordOpened(item === null ? settingsSectionRecentRef(section, projectId) : settingsItemRecentRef(item, projectId)),
};
