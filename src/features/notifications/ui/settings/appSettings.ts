// notifications がアプリの設定に出す節: 通知（と、節が自分で描く項目）
import { Bell } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { NotificationSettings } from "./NotificationSettings";
import {
  DESKTOP_NOTIFY_ITEM_NAME,
  DOCK_BADGE_ITEM_NAME,
  MENUBAR_COUNTS_ITEM_NAME,
  MENUBAR_ORDER_ITEM_NAME,
  NOTIFICATIONS_SECTION_NAME,
  TEST_NOTIFY_ITEM_NAME,
} from "@shared/notifications/settingsNames";

export const notificationsSection: SettingsSectionDef = { ...NOTIFICATIONS_SECTION_NAME, icon: Bell, order: 120, Component: NotificationSettings };
export const notificationsItems = drawnSettingsItems([DESKTOP_NOTIFY_ITEM_NAME, DOCK_BADGE_ITEM_NAME, TEST_NOTIFY_ITEM_NAME, MENUBAR_COUNTS_ITEM_NAME, MENUBAR_ORDER_ITEM_NAME]);
