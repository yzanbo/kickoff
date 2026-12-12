// chat がアプリの設定に出す節: チャット
import { MessageSquare } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { ChatSettings } from "./ChatSettings";
import { CHATS_SECTION_NAME } from "@shared/chat/settingsNames";

export const chatSection: SettingsSectionDef = { ...CHATS_SECTION_NAME, icon: MessageSquare, order: 60, Component: ChatSettings };
