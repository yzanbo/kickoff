// chat がアプリの設定に出す節: チャット（と、節が自分で描く項目）
import { MessageSquare } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { ChatSettings } from "./ChatSettings";
import {
  AI_CREATE_CHAT_ITEM_NAME,
  AI_WRITE_OTHER_PROJECTS_ITEM_NAME,
  AUTO_ARCHIVE_ITEM_NAME,
  AUTO_RESUME_ITEM_NAME,
  BUSY_WORKPLACE_ITEM_NAME,
  CHATS_SECTION_NAME,
  CLOSE_ACTION_ITEM_NAME,
  CONFIRM_ARCHIVE_ITEM_NAME,
  CONFIRM_DELETE_ITEM_NAME,
  CONFIRM_RESTORE_ITEM_NAME,
  READ_TIMING_ITEM_NAME,
} from "@shared/chat/settingsNames";

export const chatSection: SettingsSectionDef = { ...CHATS_SECTION_NAME, icon: MessageSquare, order: 60, Component: ChatSettings };
export const chatItems = drawnSettingsItems([
  READ_TIMING_ITEM_NAME,
  AUTO_ARCHIVE_ITEM_NAME,
  AUTO_RESUME_ITEM_NAME,
  CLOSE_ACTION_ITEM_NAME,
  CONFIRM_ARCHIVE_ITEM_NAME,
  CONFIRM_RESTORE_ITEM_NAME,
  CONFIRM_DELETE_ITEM_NAME,
  BUSY_WORKPLACE_ITEM_NAME,
  AI_CREATE_CHAT_ITEM_NAME,
  AI_WRITE_OTHER_PROJECTS_ITEM_NAME,
]);
