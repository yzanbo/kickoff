// settings がアプリの設定に出す節と欄: 「表示」の節（中身は持ち主の欄）・テーマ・「ショートカット」の節（キーの登録の一覧を見る・変える。と、節が自分で描く道具の項目）
import { Keyboard, Palette } from "lucide-react";
import { DISPLAY_SECTION_NAME, SHORTCUTS_DRAWN_ITEMS, SHORTCUTS_SECTION_NAME, THEME_ITEM_NAME } from "@shared/settings/settingsNames";
import { drawnSettingsItems, type SettingsItemDef, type SettingsSectionDef } from "./points";
import { DisplaySettings, ThemeField } from "./DisplaySettings";
import { ShortcutSettings } from "./shortcuts/ShortcutSettings";

export const displaySection: SettingsSectionDef = { ...DISPLAY_SECTION_NAME, icon: Palette, order: 20, Component: DisplaySettings };
export const themeItem: SettingsItemDef = { ...THEME_ITEM_NAME, order: 10, Component: ThemeField };
export const shortcutsSection: SettingsSectionDef = { ...SHORTCUTS_SECTION_NAME, icon: Keyboard, order: 35, Component: ShortcutSettings };
export const shortcutsItems = drawnSettingsItems(SHORTCUTS_DRAWN_ITEMS);
