// 会話がアプリの設定に出す欄: 「表示」の文字の大きさ・横幅・見出し・見出しのバッジ・読んでいる指示
import type { SettingsItemDef } from "@/features/settings/ui";
import { ChatFontSizeField, ChatHeaderBadgeField, ChatHeaderRowField, ChatWideField, ReadingPromptField } from "./DisplayFields";
import { FONT_SIZE_ITEM_NAME, HEADER_BADGE_ITEM_NAME, HEADER_ROW_ITEM_NAME, READING_PROMPT_ITEM_NAME, WIDE_ITEM_NAME } from "@shared/conversation/settingsNames";

export const conversationDisplayItems: SettingsItemDef[] = [
  { ...FONT_SIZE_ITEM_NAME, order: 30, Component: ChatFontSizeField },
  { ...WIDE_ITEM_NAME, order: 40, Component: ChatWideField },
  { ...HEADER_ROW_ITEM_NAME, order: 70, Component: ChatHeaderRowField },
  { ...HEADER_BADGE_ITEM_NAME, order: 80, Component: ChatHeaderBadgeField },
  { ...READING_PROMPT_ITEM_NAME, order: 90, Component: ReadingPromptField },
];
