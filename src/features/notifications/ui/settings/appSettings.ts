// notifications がアプリの設定に出す節: 通知（と、節が自分で描く項目）
import { Bell } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { NotificationSettings } from "./NotificationSettings";
import { NOTIFICATIONS_DRAWN_ITEMS, NOTIFICATIONS_SECTION_NAME } from "@shared/notifications/settingsNames";

export const notificationsSection: SettingsSectionDef = { ...NOTIFICATIONS_SECTION_NAME, icon: Bell, order: 120, Component: NotificationSettings };
export const notificationsItems = drawnSettingsItems(NOTIFICATIONS_DRAWN_ITEMS);
