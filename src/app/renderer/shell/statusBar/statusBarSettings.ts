// 殻がアプリの設定に出す欄（「表示」のステータスバー）と、ステータスバーに出す項目（オフライン）。registry が直に足す
import type { SettingsItemDef } from "@/features/settings/ui";
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { StatusBarModeField } from "./StatusBarModeField";
import { OfflineNotice } from "./OfflineNotice";

export const statusBarModeItem: SettingsItemDef = { id: "shell.statusBarMode", section: "display", order: 200, Component: StatusBarModeField };
export const offlineStatusBarItem: StatusBarItem = { id: "offline", side: "start", order: 30, Item: OfflineNotice };
