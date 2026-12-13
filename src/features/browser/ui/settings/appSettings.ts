// browser がアプリの設定に出す節: ブラウザの拡張機能（と、節が自分で描く項目）
import { Puzzle } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { BrowserExtensionsSection } from "./BrowserExtensionsSection";
import { BROWSER_DRAWN_ITEMS, BROWSER_SECTION_NAME } from "@shared/browser/settingsNames";

export const browserSection: SettingsSectionDef = { ...BROWSER_SECTION_NAME, icon: Puzzle, order: 140, Component: BrowserExtensionsSection };
export const browserSettingsItems = drawnSettingsItems(BROWSER_DRAWN_ITEMS);
