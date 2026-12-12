// settings がアプリの設定に出す節と欄: 「表示」の節（中身は持ち主の欄）・テーマ・「ショートカット」の節（キーの登録の一覧を見る・変える）
import { Keyboard, Palette } from "lucide-react";
import type { SettingsItemDef, SettingsSectionDef } from "./points";
import { DisplaySettings, ThemeField } from "./DisplaySettings";
import { ShortcutSettings } from "./shortcuts/ShortcutSettings";
import { SHORTCUTS_SECTION } from "./openSettings";

export const displaySection: SettingsSectionDef = { id: "display", scope: "app", label: "表示", icon: Palette, order: 20, Component: DisplaySettings };
export const themeItem: SettingsItemDef = { id: "settings.theme", section: "display", order: 10, Component: ThemeField };
export const shortcutsSection: SettingsSectionDef = { id: SHORTCUTS_SECTION, scope: "app", label: "ショートカット", icon: Keyboard, order: 35, Component: ShortcutSettings };
