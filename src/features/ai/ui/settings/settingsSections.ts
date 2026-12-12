// ai がプロジェクトの設定（設定の節 scope: "project"）に出す節: AI（使う AI と、その AI の新しいチャットの既定）と、節が自分で描く項目
import { Bot } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { ProjectAiSection } from "./ProjectAiSection";
import { PROJECT_AI_DEFAULTS_ITEM_NAME, PROJECT_AI_SECTION_NAME, PROJECT_PROVIDER_ITEM_NAME } from "@shared/ai/settingsNames";

export const projectAiSection: SettingsSectionDef = { ...PROJECT_AI_SECTION_NAME, icon: Bot, order: 30, common: true, Component: ProjectAiSection };
export const projectAiItems = drawnSettingsItems([
  { ...PROJECT_PROVIDER_ITEM_NAME, common: true },
  { ...PROJECT_AI_DEFAULTS_ITEM_NAME, common: true },
]);
