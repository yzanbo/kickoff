// updates が設定に出すもの: 節「Kickoff について」（バージョンと更新）と、節が自分で描く項目・ダイアログのいちばん上の更新の知らせ・⚙ の印・メインの知らせを受ける殻の hook
import { Info } from "lucide-react";
import { ABOUT_SECTION_NAME, APP_VERSION_ITEM_NAME, AUTO_CHECK_UPDATES_ITEM_NAME, CHECK_UPDATES_ITEM_NAME } from "@shared/updates/settingsNames";
import type { SettingsSectionDef, SettingsSlotDef } from "@/features/settings/ui";
import { drawnSettingsItems, SETTINGS_SLOTS } from "@/features/settings/ui";
import type { AppHost } from "@/foundation/ui/shell/points";
import { AboutSettings } from "./AboutSettings";
import { UpdateBadge, UpdateNotice } from "./UpdateNotice";
import { useUpdatesBridge } from "./updatesStore";

export const aboutSection: SettingsSectionDef = { ...ABOUT_SECTION_NAME, icon: Info, order: 180, Component: AboutSettings };
export const aboutItems = drawnSettingsItems([APP_VERSION_ITEM_NAME, AUTO_CHECK_UPDATES_ITEM_NAME, CHECK_UPDATES_ITEM_NAME]);

export const updateNoticeSlot: SettingsSlotDef = { id: "updates.notice", slot: SETTINGS_SLOTS.dialogTop, order: 10, Component: UpdateNotice };
export const updateBadgeSlot: SettingsSlotDef = { id: "updates.badge", slot: SETTINGS_SLOTS.buttonBadge, order: 10, Component: UpdateBadge };

export const updatesHost: AppHost = { id: "updates", windows: "main", useEffect: useUpdatesBridge };
