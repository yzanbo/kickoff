// notifications がアプリの設定に出す節: 通知
import { Bell } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { NotificationSettings } from "./NotificationSettings";
import { NOTIFICATIONS_SECTION_NAME } from "@shared/notifications/settingsNames";

export const notificationsSection: SettingsSectionDef = { ...NOTIFICATIONS_SECTION_NAME, icon: Bell, order: 120, Component: NotificationSettings };
