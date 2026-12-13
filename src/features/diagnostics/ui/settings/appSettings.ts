// diagnostics がアプリの設定に出す節: 診断（と、節が自分で描く項目）
import { Activity } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { DiagnosticsSettings } from "./DiagnosticsSettings";
import { DIAGNOSTICS_DRAWN_ITEMS, DIAGNOSTICS_SECTION_NAME } from "@shared/diagnostics/settingsNames";

export const diagnosticsSection: SettingsSectionDef = { ...DIAGNOSTICS_SECTION_NAME, icon: Activity, order: 170, Component: DiagnosticsSettings };
export const diagnosticsItems = drawnSettingsItems(DIAGNOSTICS_DRAWN_ITEMS);
