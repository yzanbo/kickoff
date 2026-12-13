// remoteImages がアプリの設定に出す節: リンクと画像（と、節が自分で描く項目）
import { Link2 } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { LinkSettings } from "./LinkSettings";
import { LINKS_DRAWN_ITEMS, LINKS_SECTION_NAME } from "@shared/remoteImages/settingsNames";

export const linksSection: SettingsSectionDef = { ...LINKS_SECTION_NAME, icon: Link2, order: 100, Component: LinkSettings };
export const linksItems = drawnSettingsItems(LINKS_DRAWN_ITEMS);
