// 通知の設定の PUT の zod（表は @shared/notifications/settings）
import { z } from "zod";
import { defineSettingSchemas } from "@/foundation/core/settings/defineSettingSchemas";
import { COUNTED_COLUMNS } from "@shared/chat/stateCounts";
import { MENUBAR_ORDERS } from "@shared/notifications/menubar";
import { notificationSettings } from "@shared/notifications/settings";

export const notificationSettingSchemas = defineSettingSchemas(notificationSettings, {
  desktop_notifications: z.boolean(),
  dock_badge: z.boolean(),
  // 並べる順はメインが決めるので送った順は問わないが、同じ状態の重なりは断る
  menubar_counts: z.array(z.enum(COUNTED_COLUMNS)).max(COUNTED_COLUMNS.length).refine((list) => new Set(list).size === list.length, "同じ状態が 2 回あります"),
  menubar_order: z.enum(MENUBAR_ORDERS),
});
