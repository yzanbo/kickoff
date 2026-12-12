// compact がプロジェクトの設定（設定の節 scope: "project"）に出す節: 圧縮前・圧縮後指示（そのプロジェクトの指示）と、節が自分で描く項目
import { Shrink } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { CompactPromptSettings } from "./CompactPromptSettings";
import { POST_COMPACT_PROMPT_ITEM_NAMES, PRE_COMPACT_PROMPT_ITEM_NAMES, PROJECT_COMPACT_SECTION_NAME } from "@shared/compact/settingsNames";

export const projectCompactSection: SettingsSectionDef = { ...PROJECT_COMPACT_SECTION_NAME, icon: Shrink, order: 60, common: true, Component: CompactPromptSettings };
export const projectCompactItems = drawnSettingsItems([
  { ...PRE_COMPACT_PROMPT_ITEM_NAMES.project, common: true },
  { ...POST_COMPACT_PROMPT_ITEM_NAMES.project, common: true },
]);
