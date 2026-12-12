// terminal がアプリの設定に出す節: ターミナル
import { SquareTerminal } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { TerminalSettings } from "./TerminalSettings";
import { TERMINAL_SECTION_NAME } from "@shared/terminal/settingsNames";

export const terminalSection: SettingsSectionDef = { ...TERMINAL_SECTION_NAME, icon: SquareTerminal, order: 130, Component: TerminalSettings };
