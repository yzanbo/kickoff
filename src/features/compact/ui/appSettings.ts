// compact がアプリの設定に出す節と欄: 圧縮前・圧縮後指示の節（と、節が自分で描く項目）
import { Shrink } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { CompactPromptSettings } from "./CompactPromptSettings";
import { COMPACT_DRAWN_ITEMS, COMPACT_SECTION_NAME } from "@shared/compact/settingsNames";

export const compactAppSection: SettingsSectionDef = { ...COMPACT_SECTION_NAME, icon: Shrink, order: 80, Component: CompactPromptSettings };
export const compactAppItems = drawnSettingsItems(COMPACT_DRAWN_ITEMS);
