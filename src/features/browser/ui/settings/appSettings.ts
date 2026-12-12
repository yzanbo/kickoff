// browser がアプリの設定に出す節: ブラウザの拡張機能（と、節が自分で描く項目）
import { Puzzle } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { BrowserExtensionsSection } from "./BrowserExtensionsSection";
import { ADDED_EXTENSIONS_ITEM_NAME, BROWSER_SECTION_NAME, EXTENSION_FOLDER_ITEM_NAME, KNOWN_EXTENSIONS_ITEM_NAME } from "@shared/browser/settingsNames";

export const browserSection: SettingsSectionDef = { ...BROWSER_SECTION_NAME, icon: Puzzle, order: 140, Component: BrowserExtensionsSection };
export const browserSettingsItems = drawnSettingsItems([ADDED_EXTENSIONS_ITEM_NAME, KNOWN_EXTENSIONS_ITEM_NAME, EXTENSION_FOLDER_ITEM_NAME]);
