// chat がアプリの設定に出す節: チャット（と、節が自分で描く項目）
import { MessageSquare } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { ChatSettings } from "./ChatSettings";
import { CHATS_DRAWN_ITEMS, CHATS_SECTION_NAME } from "@shared/chat/settingsNames";

export const chatSection: SettingsSectionDef = { ...CHATS_SECTION_NAME, icon: MessageSquare, order: 60, Component: ChatSettings };
export const chatItems = drawnSettingsItems(CHATS_DRAWN_ITEMS);
