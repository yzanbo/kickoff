// compact がアプリの設定に出す節と欄: 圧縮前・圧縮後指示の節（と、節が自分で描く項目）・「チャット」の節の自動圧縮を始める量
import { Shrink } from "lucide-react";
import { drawnSettingsItems, type SettingsItemDef, type SettingsSectionDef } from "@/features/settings/ui";
import { AutoCompactSetting } from "./AutoCompactSetting";
import { CompactPromptSettings } from "./CompactPromptSettings";
import { AUTO_COMPACT_ITEM_NAME, COMPACT_SECTION_NAME, POST_COMPACT_PROMPT_ITEM_NAMES, PRE_COMPACT_PROMPT_ITEM_NAMES } from "@shared/compact/settingsNames";

export const compactAppSection: SettingsSectionDef = { ...COMPACT_SECTION_NAME, icon: Shrink, order: 80, Component: CompactPromptSettings };
export const compactAppItems = drawnSettingsItems([PRE_COMPACT_PROMPT_ITEM_NAMES.app, POST_COMPACT_PROMPT_ITEM_NAMES.app]);

/** 「チャット」の節（chat の ChatSettings）の、自動のアーカイブの次に置く欄 */
export const autoCompactItem: SettingsItemDef = { ...AUTO_COMPACT_ITEM_NAME, order: 10, Component: AutoCompactSetting };
