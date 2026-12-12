// terminal がアプリの設定に出す節: ターミナル（と、節が自分で描く項目）
import { SquareTerminal } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { TerminalSettings } from "./TerminalSettings";
import { EXTERNAL_TERMINAL_ITEM_NAME, TERMINAL_SECTION_NAME } from "@shared/terminal/settingsNames";

export const terminalSection: SettingsSectionDef = { ...TERMINAL_SECTION_NAME, icon: SquareTerminal, order: 130, Component: TerminalSettings };
export const terminalItems = drawnSettingsItems([EXTERNAL_TERMINAL_ITEM_NAME]);
