// chatList がアプリの設定に出す欄: 「表示」の状態ごとの一覧のまとめ方（プロジェクトの見出しのすぐ後ろ）
import type { SettingsItemDef } from "@/features/settings/ui";
import { ActiveChatsGroupingField } from "./ActiveChatsGroupingControls";
import { ACTIVE_CHATS_GROUPING_ITEM_NAME } from "@shared/chatList/settingsNames";

export const activeChatsGroupingItem: SettingsItemDef = { ...ACTIVE_CHATS_GROUPING_ITEM_NAME, order: 175, Component: ActiveChatsGroupingField };
