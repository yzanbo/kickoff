// settings がステータスバーに出す項目: 設定の歯車（いちばん左）
import type { StatusBarItem } from "@/foundation/ui/shell/points";
import { SettingsStatusBarButton } from "./SettingsStatusBarButton";

export const settingsStatusBarItem: StatusBarItem = { id: "settings", side: "start", order: 10, Item: SettingsStatusBarButton };
