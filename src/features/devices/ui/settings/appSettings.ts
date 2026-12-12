// devices がアプリの設定に出すもの: 節「スマホ連携」と、節「接続」の Kickoff サーバーのカード
import { Smartphone } from "lucide-react";
import type { SettingsItemDef, SettingsSectionDef } from "@/features/settings/ui";
import { MobileSettings } from "./MobileSettings";
import { ServerStatusCard } from "./ServerStatusCard";
import { MOBILE_SECTION_NAME, SERVER_STATUS_ITEM_NAME } from "@shared/devices/settingsNames";

export const mobileSection: SettingsSectionDef = { ...MOBILE_SECTION_NAME, icon: Smartphone, order: 150, Component: MobileSettings };

/** 「接続」の節のカードの並びのいちばん前（AI・GitHub のカードより前） */
export const serverStatusItem: SettingsItemDef = { ...SERVER_STATUS_ITEM_NAME, order: 10, Component: ServerStatusCard };
