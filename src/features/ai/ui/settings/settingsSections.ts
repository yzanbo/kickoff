// ai がプロジェクトの設定（設定の節 scope: "project"）に出す節: AI（使う AI と、その AI の新しいチャットの既定）
import { Bot } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { ProjectAiSection } from "./ProjectAiSection";
import { PROJECT_AI_SECTION_NAME } from "@shared/ai/settingsNames";

export const projectAiSection: SettingsSectionDef = { ...PROJECT_AI_SECTION_NAME, icon: Bot, order: 30, common: true, Component: ProjectAiSection };
