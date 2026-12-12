// chatList がアプリの設定に出す欄: 「表示」の状態ごとのチャットのまとめ方（プロジェクトの見出しのすぐ後ろ）
import type { SettingsItemDef } from "@/features/settings/ui";
import { StateChatsGroupingField } from "./StateChatsGroupingControls";
import { STATE_CHATS_GROUPING_ITEM_NAME } from "@shared/chatList/settingsNames";

export const stateChatsGroupingItem: SettingsItemDef = { ...STATE_CHATS_GROUPING_ITEM_NAME, order: 175, Component: StateChatsGroupingField };
