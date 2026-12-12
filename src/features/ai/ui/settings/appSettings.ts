// ai がアプリの設定に出す節: 使用状況・接続・AI の既定（と、節が自分で描く項目）
import { Bot, Gauge, PlugZap } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { UsagePanel } from "@/features/ai/ui/usage/UsagePanel";
import { ConnectionSettings } from "./ConnectionSettings";
import { AiDefaultsSettings } from "./AiDefaultsSettings";
import {
  AI_DEFAULTS_CARD_ITEM_NAMES,
  AI_DEFAULTS_SECTION_NAME,
  CONNECTION_CARD_ITEM_NAMES,
  CONNECTION_RECHECK_ITEM_NAME,
  CONNECTION_SECTION_NAME,
  EDIT_SCOPE_DEFAULT_ITEM_NAME,
  GITHUB_CLI_ITEM_NAME,
  NEW_PROJECT_PROVIDER_ITEM_NAME,
  PROVIDER_AUTH_ITEM_NAME,
  SANDBOX_DEFAULT_ITEM_NAME,
  USAGE_REFRESH_ITEM_NAME,
  USAGE_SECTION_NAME,
  USAGE_SERVICE_ITEM_NAMES,
} from "@shared/ai/settingsNames";
import { PROVIDER_IDS } from "@shared/settings/types";

/** 使用状況（サービスごと。Claude Code はステータスバーの使用量と同じもの） */
export const usageSection: SettingsSectionDef = { ...USAGE_SECTION_NAME, icon: Gauge, order: 10, Component: UsagePanel };
export const connectionSection: SettingsSectionDef = { ...CONNECTION_SECTION_NAME, icon: PlugZap, order: 40, Component: ConnectionSettings };
export const aiDefaultsSection: SettingsSectionDef = { ...AI_DEFAULTS_SECTION_NAME, icon: Bot, order: 50, Component: AiDefaultsSettings };
export const usageItems = drawnSettingsItems([USAGE_REFRESH_ITEM_NAME, ...PROVIDER_IDS.map((p) => USAGE_SERVICE_ITEM_NAMES[p])]);
export const connectionItems = drawnSettingsItems([CONNECTION_RECHECK_ITEM_NAME, ...PROVIDER_IDS.map((p) => CONNECTION_CARD_ITEM_NAMES[p]), GITHUB_CLI_ITEM_NAME, PROVIDER_AUTH_ITEM_NAME]);
export const aiDefaultsItems = drawnSettingsItems([NEW_PROJECT_PROVIDER_ITEM_NAME, ...Object.values(AI_DEFAULTS_CARD_ITEM_NAMES), SANDBOX_DEFAULT_ITEM_NAME, EDIT_SCOPE_DEFAULT_ITEM_NAME]);
