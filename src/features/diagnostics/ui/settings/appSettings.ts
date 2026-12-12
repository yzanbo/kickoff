// diagnostics がアプリの設定に出す節: 診断
import { Activity } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { DiagnosticsSettings } from "./DiagnosticsSettings";
import { DIAGNOSTICS_SECTION_NAME } from "@shared/diagnostics/settingsNames";

export const diagnosticsSection: SettingsSectionDef = { ...DIAGNOSTICS_SECTION_NAME, icon: Activity, order: 170, Component: DiagnosticsSettings };
