// ai がアプリの設定に出す節: 使用状況・接続・AI の既定
import { Bot, Gauge, PlugZap } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { UsagePanel } from "@/features/ai/ui/usage/UsagePanel";
import { ConnectionSettings } from "./ConnectionSettings";
import { AiDefaultsSettings } from "./AiDefaultsSettings";
import { AI_DEFAULTS_SECTION_NAME, CONNECTION_SECTION_NAME, USAGE_SECTION_NAME } from "@shared/ai/settingsNames";

/** 使用状況（サービスごと。Claude Code はステータスバーの使用量と同じもの） */
export const usageSection: SettingsSectionDef = { ...USAGE_SECTION_NAME, icon: Gauge, order: 10, Component: UsagePanel };
export const connectionSection: SettingsSectionDef = { ...CONNECTION_SECTION_NAME, icon: PlugZap, order: 40, Component: ConnectionSettings };
export const aiDefaultsSection: SettingsSectionDef = { ...AI_DEFAULTS_SECTION_NAME, icon: Bot, order: 50, Component: AiDefaultsSettings };
