// remoteImages がアプリの設定に出す節: リンクと画像（と、節が自分で描く項目）
import { Link2 } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { LinkSettings } from "./LinkSettings";
import { EXTERNAL_BROWSER_ITEM_NAME, LINK_OPEN_IN_ITEM_NAME, LINKS_SECTION_NAME, TRUSTED_LINK_DOMAINS_ITEM_NAME } from "@shared/remoteImages/settingsNames";

export const linksSection: SettingsSectionDef = { ...LINKS_SECTION_NAME, icon: Link2, order: 100, Component: LinkSettings };
export const linksItems = drawnSettingsItems([LINK_OPEN_IN_ITEM_NAME, EXTERNAL_BROWSER_ITEM_NAME, TRUSTED_LINK_DOMAINS_ITEM_NAME]);
