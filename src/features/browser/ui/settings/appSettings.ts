// browser がアプリの設定に出す節: ブラウザの拡張機能
import { Puzzle } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { BrowserExtensionsSection } from "./BrowserExtensionsSection";
import { BROWSER_SECTION_NAME } from "@shared/browser/settingsNames";

export const browserSection: SettingsSectionDef = { ...BROWSER_SECTION_NAME, icon: Puzzle, order: 140, Component: BrowserExtensionsSection };
