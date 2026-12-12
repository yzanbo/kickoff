// diagnostics がアプリの設定に出す節: 診断（と、節が自分で描く項目）
import { Activity } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { DiagnosticsSettings } from "./DiagnosticsSettings";
import {
  ALWAYS_RECORDED_ITEM_NAME,
  DIAGNOSTICS_SAVE_DIR_ITEM_NAME,
  DIAGNOSTICS_SECTION_NAME,
  RECENT_RECORDS_ITEM_NAME,
  RECORD_PERFORMANCE_ITEM_NAME,
} from "@shared/diagnostics/settingsNames";

export const diagnosticsSection: SettingsSectionDef = { ...DIAGNOSTICS_SECTION_NAME, icon: Activity, order: 170, Component: DiagnosticsSettings };
export const diagnosticsItems = drawnSettingsItems([RECORD_PERFORMANCE_ITEM_NAME, ALWAYS_RECORDED_ITEM_NAME, DIAGNOSTICS_SAVE_DIR_ITEM_NAME, RECENT_RECORDS_ITEM_NAME]);
